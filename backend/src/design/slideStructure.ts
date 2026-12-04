import { z } from 'zod';
import prisma from '../infra/prisma.js';
import { isRecord } from '../infra/utils.js';
import { createError } from '../middleware/errorHandler.js';
import { sanitizeSlideCss, sanitizeSlideHtml } from './htmlDesign.js';
import { liveSlideSchema, sanitizeLiveCss, type LiveSlide } from './liveDeck.js';
import { mergeSlidesIntoPost, persistPostContent, type PostWithSlides } from './postHelper.js';
import { snapshotPost } from './postVersions.js';

/**
 * Estrutura do deck pelo editor: duplicar, excluir, mover e reinserir um slide.
 *
 * Antes só dava para mexer DENTRO de um slide; para tirar ou trocar a ordem a pessoa pedia à IA
 * ou ia para o Canva. O servidor monta a ordem nova a partir do que já está gravado (o HTML não
 * viaja do navegador, a não ser no `insert`, que é sanitizado como qualquer edição de código).
 *
 * Tudo que é guardado POR ÍNDICE anda junto com o slide: o roteiro ao vivo (`content.live.slides`)
 * e os ajustes de animação por slide (`content.motion.perSlide`). Sem isso, excluir o slide 2
 * deixava o movimento do 3 tocando no 4.
 */
export const MAX_DECK_SLIDES = 200;
const MAX_MOTION_OVERRIDE_CHARS = 2000;

export const slideStructureSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('duplicate'), index: z.number().int().min(0) }),
  z.object({ op: z.literal('delete'), index: z.number().int().min(0) }),
  z.object({ op: z.literal('move'), index: z.number().int().min(0), to: z.number().int().min(0) }),
  z.object({
    op: z.literal('insert'),
    /** Posição em que o slide entra (0 = primeiro; igual à quantidade = último). */
    index: z.number().int().min(0),
    slide: z.object({ html: z.string().min(1).max(400_000), css: z.string().max(200_000).optional() }),
    live: liveSlideSchema.optional(),
    motion: z.record(z.string(), z.unknown()).optional(),
  }),
]);
export type SlideStructureOp = z.infer<typeof slideStructureSchema>;

interface Entry {
  slide: Record<string, unknown>;
  live: LiveSlide | Record<string, never>;
  motion: unknown;
}

/** Parte pura: aplica a operação sobre o conteúdo já mesclado e devolve o conteúdo novo. */
export function rearrangeDeck(content: Record<string, unknown>, op: SlideStructureOp): Record<string, unknown> {
  const slides = (Array.isArray(content.slides) ? content.slides : []) as Array<Record<string, unknown>>;
  const liveRaw = isRecord(content.live) && Array.isArray(content.live.slides) ? (content.live.slides as unknown[]) : null;
  const motionRaw = isRecord(content.motion) && isRecord(content.motion.perSlide) ? content.motion.perSlide : null;

  const entries: Entry[] = slides.map((slide, i) => ({
    slide,
    live: (liveRaw && isRecord(liveRaw[i]) ? liveRaw[i] : {}) as LiveSlide,
    motion: motionRaw ? motionRaw[String(i)] : undefined,
  }));
  const count = entries.length;
  const inRange = (i: number) => i >= 0 && i < count;

  if (op.op === 'duplicate') {
    if (!inRange(op.index)) throw createError(400, 'slide fora do limite');
    if (count >= MAX_DECK_SLIDES) throw createError(400, `A peça já tem ${MAX_DECK_SLIDES} slides.`);
    const src = entries[op.index]!;
    // Cópia profunda: os dois slides passam a ser editados separadamente.
    entries.splice(op.index + 1, 0, JSON.parse(JSON.stringify(src)) as Entry);
  } else if (op.op === 'delete') {
    if (!inRange(op.index)) throw createError(400, 'slide fora do limite');
    if (count <= 1) throw createError(400, 'A peça precisa de pelo menos um slide.');
    entries.splice(op.index, 1);
  } else if (op.op === 'move') {
    if (!inRange(op.index) || !inRange(op.to)) throw createError(400, 'slide fora do limite');
    const [moved] = entries.splice(op.index, 1);
    entries.splice(op.to, 0, moved!);
  } else {
    if (op.index > count) throw createError(400, 'slide fora do limite');
    if (count >= MAX_DECK_SLIDES) throw createError(400, `A peça já tem ${MAX_DECK_SLIDES} slides.`);
    const html = sanitizeSlideHtml(op.slide.html);
    if (!html.trim()) throw createError(400, 'html ficou vazio após a sanitização');
    if (op.motion && JSON.stringify(op.motion).length > MAX_MOTION_OVERRIDE_CHARS) throw createError(400, 'motion grande demais');
    const live = op.live ? (op.live.css ? { ...op.live, css: sanitizeLiveCss(op.live.css) } : op.live) : {};
    entries.splice(op.index, 0, {
      slide: { html, ...(op.slide.css ? { css: sanitizeSlideCss(op.slide.css) } : {}) },
      live,
      motion: op.motion,
    });
  }

  const next: Record<string, unknown> = {
    ...content,
    // `id` é da linha antiga do banco; `metadata` vai explícito para não ficar preso à POSIÇÃO.
    slides: entries.map(({ slide }) => {
      const { id: _id, ...rest } = slide;
      return { ...rest, metadata: rest.metadata ?? {} };
    }),
  };
  if (liveRaw) next.live = { ...(content.live as Record<string, unknown>), slides: entries.map((e) => e.live) };
  if (motionRaw) {
    const perSlide: Record<string, unknown> = {};
    entries.forEach((e, i) => {
      if (e.motion !== undefined) perSlide[String(i)] = e.motion;
    });
    next.motion = { ...(content.motion as Record<string, unknown>), perSlide };
  }
  return next;
}

const LABEL: Record<SlideStructureOp['op'], (n: number) => string> = {
  duplicate: (n) => `Antes de duplicar o slide ${n}`,
  delete: (n) => `Antes de excluir o slide ${n}`,
  move: (n) => `Antes de mover o slide ${n}`,
  insert: (n) => `Antes de inserir um slide na posição ${n}`,
};

/** Autorização (quem pode editar este post) é de quem chama. */
export async function applySlideStructure(input: { postId: string; op: SlideStructureOp; userId?: string }) {
  const load = () =>
    prisma.post.findFirst({ where: { id: input.postId }, include: { slides: { orderBy: { position: 'asc' } } } });

  const post = await load();
  if (!post) throw createError(404, 'Post não encontrado');
  const content = mergeSlidesIntoPost(post as unknown as PostWithSlides).content;
  if (!isRecord(content) || content.kind !== 'html-design' || !Array.isArray(content.slides)) {
    throw createError(400, 'Disponível apenas para designs html-design');
  }

  const next = rearrangeDeck(content, input.op);

  // Excluir é o que mais dói errar: o ponto de volta é garantido (MANUAL não passa pela janela
  // de espera que as gravações comuns do editor têm).
  await snapshotPost(post.id, {
    source: input.op.op === 'delete' ? 'MANUAL' : 'EDITOR',
    label: LABEL[input.op.op](input.op.index + 1),
    userId: input.userId,
  });
  await persistPostContent(post.id, next);

  const saved = await load();
  const merged = mergeSlidesIntoPost(saved as unknown as PostWithSlides).content as Record<string, unknown>;
  return { content: merged, slideCount: (merged.slides as unknown[]).length };
}
