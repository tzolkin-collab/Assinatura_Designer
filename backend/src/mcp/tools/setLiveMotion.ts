import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  LIVE_FX,
  LIVE_FX_GUIDE,
  checkLiveSelectors,
  liveSlideSchema,
  sanitizeLiveCss,
  type LiveDeck,
} from '../../design/liveDeck.js';
import { snapshotPost } from '../../design/postVersions.js';
import prisma from '../../infra/prisma.js';
import { WRITE_SCOPE } from '../config.js';
import { editorUrl, loadMutableDesign } from './designs.js';
import { ToolUserError, type McpToolDefinition } from './types.js';

const inputSchema = {
  brandSlug: z.string().trim().min(1).max(100).describe('Slug da marca, de list_brands.'),
  postId: z.string().uuid().describe('Id da peça, de save_presentation ou list_designs.'),
  slides: z
    .array(liveSlideSchema)
    .max(60)
    .optional()
    .describe('Um item por slide, na ordem (o 1º item é o slide 1). Slide sem item ou com {} fica parado. Substitui o roteiro inteiro.'),
  clear: z.boolean().optional().describe('true apaga o roteiro: a peça volta ao player comum.'),
};

const issueSchema = z.object({ slide: z.number(), where: z.string(), selector: z.string(), problem: z.string() });
const outputSchema = {
  postId: z.string(),
  slideCount: z.number(),
  slidesWithMotion: z.number(),
  builds: z.number(),
  issues: z.array(issueSchema),
  ok: z.boolean(),
  cleared: z.boolean(),
  versionNote: z.string(),
  editorUrl: z.string().nullable(),
};

const FX_LIST = LIVE_FX.map((fx) => `${fx} (${LIVE_FX_GUIDE[fx]})`).join('; ');

export const setLiveMotionTool: McpToolDefinition<typeof inputSchema, typeof outputSchema> = {
  name: 'set_live_motion',
  title: 'Coreografar a apresentação ao vivo',
  description:
    'Grava o roteiro de movimento da apresentação ao vivo de uma peça (botão "Ao vivo" do editor e a página pública). ' +
    'Você não escreve script nem escolhe curva: diz, por slide, QUEM entra, com qual efeito e QUANDO; o runtime do Designer anima ' +
    'com uma tabela fixa de curvas. Leia o HTML com get_design (includeSource: true) antes: os alvos são seletores CSS das classes do slide.\n' +
    `Efeitos (fx): ${FX_LIST}.\n` +
    'Por slide: `enter` (passos da entrada), `builds` (cada item é um clique a mais no slide: revele o que a fala revela), ' +
    '`in` (como o slide nasce do anterior): wipe (cortina, padrão), cut, carry (o `from` do slide anterior atravessa até o `to` deste, ' +
    'o fundo troca de cor por baixo; use para um fio visual que continua entre slides) ou collapse (o `from` se recolhe num ponto de `into`, ' +
    'e o slide nasce dali). Com carry/collapse, a entrada vai em `in.steps`; mantenha `enter` também (vale quando se pula para o slide).\n' +
    'Coreografia: UM protagonista por slide entra primeiro e anda mais; apoio entra depois e anda menos; decoração só aparece (fade). ' +
    'Vários itens iguais: each "wave". Não anime tudo: o que não tem papel fica parado. Não repita a mesma entrada em todo slide.\n' +
    'Devolve `issues` com todo seletor que não acha nada no slide: efeito sem alvo simplesmente não acontece. Corrija até voltar vazio. ' +
    'A versão anterior da peça fica guardada (restore_version).',
  scope: WRITE_SCOPE,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  inputSchema,
  outputSchema,
  brandArg: 'brandSlug',

  async handler(ctx, args) {
    if (!args.clear && !args.slides) {
      throw new ToolUserError('Envie `slides` com o roteiro, ou `clear: true` para apagar.', 'live_missing');
    }
    const row = await loadMutableDesign(ctx, args.postId);
    const post = await prisma.post.findFirst({
      where: { id: row.id, brandId: ctx.brand!.id },
      select: { slides: { orderBy: { position: 'asc' }, select: { contentJson: true } } },
    });
    const slidesHtml = (post?.slides ?? []).map((s) => {
      const cj = (s.contentJson ?? {}) as { html?: unknown };
      return typeof cj.html === 'string' ? cj.html : '';
    });
    const slideCount = slidesHtml.length;
    if (slideCount === 0) throw new ToolUserError('Esta peça não tem slides em HTML.', 'not_renderable');

    const base = (row.content && typeof row.content === 'object' ? row.content : {}) as Record<string, unknown>;
    const url = editorUrl(ctx.frontendOrigin, ctx.brand!.slug, row.id);
    const versionNote = 'A versão anterior ficou guardada (list_versions / restore_version).';

    if (args.clear) {
      const { live: _old, ...rest } = base;
      await snapshotPost(row.id, { source: 'AI', userId: ctx.userId, label: 'Antes de apagar o roteiro ao vivo' });
      await prisma.post.update({ where: { id: row.id }, data: { content: rest as Prisma.InputJsonValue } });
      return {
        text: `Roteiro ao vivo apagado. A peça volta ao player comum. ${versionNote}`,
        structured: { postId: row.id, slideCount, slidesWithMotion: 0, builds: 0, issues: [], ok: true, cleared: true, versionNote, editorUrl: url },
      };
    }

    const slides = args.slides!;
    if (slides.length > slideCount) {
      throw new ToolUserError(`A peça tem ${slideCount} slides e o roteiro trouxe ${slides.length}.`, 'live_too_many_slides');
    }
    const live: LiveDeck = {
      version: 1,
      slides: Array.from({ length: slideCount }, (_, i) => {
        const s = slides[i] ?? {};
        return s.css ? { ...s, css: sanitizeLiveCss(s.css) } : s;
      }),
    };
    const slidesWithMotion = live.slides.filter((s) => s.enter?.length || s.builds?.length || s.in).length;
    if (slidesWithMotion === 0) {
      throw new ToolUserError('O roteiro não tem movimento em nenhum slide. Para tirar o roteiro, use clear: true.', 'live_empty');
    }
    const builds = live.slides.reduce((n, s) => n + (s.builds?.length ?? 0), 0);
    const issues = checkLiveSelectors(live, slidesHtml);

    await snapshotPost(row.id, { source: 'AI', userId: ctx.userId, label: 'Antes do roteiro ao vivo pelo agente' });
    await prisma.post.update({
      where: { id: row.id },
      data: { content: { ...base, live } as unknown as Prisma.InputJsonValue },
    });

    const ok = issues.length === 0;
    const text = [
      `Roteiro ao vivo gravado: ${slidesWithMotion} de ${slideCount} slides com movimento, ${builds} build(s) por clique.`,
      ok
        ? 'Todos os seletores acharam o elemento no slide.'
        : `${issues.length} seletor(es) não acham nada; esses efeitos não vão acontecer. Corrija e chame de novo:\n` +
          issues
            .slice(0, 20)
            .map((i) => `- Slide ${i.slide} · ${i.where}: "${i.selector}" (${i.problem})`)
            .join('\n'),
      'O movimento só aparece no modo "Ao vivo" do editor e na página pública; render_slides mostra o estado final, parado.',
      versionNote,
      url ? `Editor: ${url}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return {
      text,
      structured: { postId: row.id, slideCount, slidesWithMotion, builds, issues, ok, cleared: false, versionNote, editorUrl: url },
    };
  },
};
