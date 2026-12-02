import sharp from 'sharp';
import { z } from 'zod';
import { scanAndShoot } from '../../export/htmlRaster.js';
import { mergeSlidesIntoPost } from '../../design/postHelper.js';
import { resolveRenderableDeckWithFonts } from '../../design/renderableDeck.js';
import prisma from '../../infra/prisma.js';
import { READ_SCOPE } from '../config.js';
import { ToolUserError, type McpToolDefinition } from './types.js';

/** Slides por chamada: cada imagem custa contexto ao agente. Peça maior se pede em partes. */
export const MAX_SLIDES_PER_CALL = 6;
/** Largura da imagem que o agente vê. Dá para ler um rótulo de 22px num slide de 1920. */
const VIEW_WIDTH = 1024;

/**
 * Conferência OBJETIVA, medida no Chromium depois do layout e das fontes. Roda na página do slide.
 * Só aponta o que dá para medir sem opinião: texto fora do canvas, texto cortado pela caixa, texto
 * sobre texto e letra pequena demais. Composição e gosto ficam com o checklist visual.
 */
export const QA_SCRIPT = String.raw`(() => {
  const W = window.innerWidth, H = window.innerHeight;
  const root = document.querySelector('.slide-root') || document.body;
  const minFont = Math.round(Math.min(W, H) * 0.0167);
  const issues = [];
  const snip = (el) => (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const px = (n) => Math.round(n);
  const own = [...root.querySelectorAll('*')].filter((el) => {
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'text') return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    return [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  });
  const boxes = [];
  for (const el of own) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const text = snip(el);
    // Parte VISÍVEL do texto: o que sobra depois de cada caixa que recorta (overflow) e do canvas.
    const vis = { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, W), bottom: Math.min(r.bottom, H) };
    let cut = false;
    if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) {
      issues.push({ kind: 'fora_do_canvas', text, detail: 'texto em x ' + px(r.left) + '..' + px(r.right) + ', y ' + px(r.top) + '..' + px(r.bottom) + ' (canvas ' + W + 'x' + H + ')' });
      cut = true;
    }
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const ar = a.getBoundingClientRect();
      if (!cut && (r.left < ar.left - 1 || r.right > ar.right + 1 || r.top < ar.top - 1 || r.bottom > ar.bottom + 1)) {
        issues.push({ kind: 'texto_cortado', text, detail: 'o texto passa ' + px(Math.max(ar.left - r.left, r.right - ar.right, ar.top - r.top, r.bottom - ar.bottom)) + 'px da caixa que o recorta' });
        cut = true;
      }
      vis.left = Math.max(vis.left, ar.left); vis.top = Math.max(vis.top, ar.top);
      vis.right = Math.min(vis.right, ar.right); vis.bottom = Math.min(vis.bottom, ar.bottom);
    }
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size && size < minFont) issues.push({ kind: 'letra_pequena', text, detail: px(size) + 'px; o mínimo legível neste canvas é ' + minFont + 'px' });
    if (vis.right > vis.left && vis.bottom > vis.top) boxes.push({ el, r: vis, text });
  }
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (ix > 4 && iy > 4) issues.push({ kind: 'texto_sobreposto', text: a.text + ' × ' + b.text, detail: px(ix) + 'x' + px(iy) + 'px em comum' });
    }
  }
  return issues.slice(0, 20);
})()`;

/** O que o agente responde OLHANDO a imagem. É a parte que o código não mede. */
export const VISUAL_CHECKLIST: readonly string[] = [
  'Há algum texto cortado, colado na borda ou fora da área de respiro?',
  'Algum texto ou elemento cobre um rosto, ou corta a cabeça de alguém numa foto?',
  'O texto se lê bem em cada fundo (contraste, tamanho, peso)?',
  'O olho vai primeiro para o que importa no slide? Há um único protagonista?',
  'A composição repete a do slide vizinho (mesma divisão, título no mesmo lugar)?',
  'Algo parece template genérico: ícone decorativo sem função, card dentro de card, gradiente sem motivo?',
  'O slide segue as referências aprovadas e o brief da marca? (Compare com eles, nunca com peças geradas antes.)',
];

const issueSchema = z.object({ kind: z.string(), text: z.string(), detail: z.string() });

const inputSchema = {
  brandSlug: z.string().trim().min(1).max(100).describe('Slug da marca, de list_brands.'),
  postId: z.string().uuid().describe('Id da peça, de save_presentation ou list_designs.'),
  slides: z
    .array(z.number().int().min(1).max(60))
    .min(1)
    .max(MAX_SLIDES_PER_CALL)
    .optional()
    .describe(`Números dos slides (a partir de 1), até ${MAX_SLIDES_PER_CALL} por chamada. Sem este campo: os ${MAX_SLIDES_PER_CALL} primeiros.`),
};

const outputSchema = {
  postId: z.string(),
  width: z.number(),
  height: z.number(),
  slideCount: z.number(),
  slides: z.array(z.object({ index: z.number(), issues: z.array(issueSchema) })),
  issuesTotal: z.number(),
  notRendered: z.array(z.number()),
  checklist: z.array(z.string()),
};

type Issue = z.infer<typeof issueSchema>;

export const renderSlidesTool: McpToolDefinition<typeof inputSchema, typeof outputSchema> = {
  name: 'render_slides',
  title: 'Ver os slides renderizados',
  description:
    'Renderiza slides de uma peça exatamente como o Designer os exporta e devolve as IMAGENS para você olhar, junto com uma ' +
    'conferência medida no navegador (texto fora do canvas, texto cortado, texto sobreposto, letra pequena demais). ' +
    `Chame depois de cada save_presentation ou update_slide, até ${MAX_SLIDES_PER_CALL} slides por vez. Responda o checklist olhando ` +
    'as imagens e corrija antes de dizer que terminou. Salvar sem erro não quer dizer que ficou bom; a peça só está pronta ' +
    'quando a conferência medida volta vazia.',
  scope: READ_SCOPE,
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  inputSchema,
  outputSchema,
  brandArg: 'brandSlug',
  async handler(ctx, args) {
    const post = await prisma.post.findFirst({
      where: { id: args.postId, brandId: ctx.brand!.id },
      include: { slides: { orderBy: { position: 'asc' } } },
    });
    if (!post) throw new ToolUserError('Peça não encontrada nesta marca.', 'post_not_found');

    const deck = await resolveRenderableDeckWithFonts(mergeSlidesIntoPost(post).content);
    if (!deck || deck.count === 0) {
      throw new ToolUserError('Esta peça não tem slides em HTML para renderizar.', 'not_renderable');
    }

    const asked = args.slides ?? Array.from({ length: Math.min(deck.count, MAX_SLIDES_PER_CALL) }, (_, i) => i + 1);
    const wanted = [...new Set(asked)].sort((a, b) => a - b);
    const notRendered = wanted.filter((n) => n > deck.count);
    const toRender = wanted.filter((n) => n <= deck.count);
    if (toRender.length === 0) {
      throw new ToolUserError(`A peça tem ${deck.count} slides; nenhum dos pedidos existe.`, 'slide_out_of_range');
    }

    const slides: Array<{ index: number; issues: Issue[] }> = [];
    const images: Array<{ data: string; mimeType: 'image/jpeg' }> = [];
    for (const n of toRender) {
      const { scan, png } = await scanAndShoot<Issue[] | null>(deck.docAt(n - 1), { width: deck.width, height: deck.height }, QA_SCRIPT);
      const view = await sharp(png).resize({ width: Math.min(VIEW_WIDTH, deck.width) }).jpeg({ quality: 82 }).toBuffer();
      images.push({ data: view.toString('base64'), mimeType: 'image/jpeg' });
      slides.push({ index: n, issues: Array.isArray(scan) ? scan : [] });
    }

    const issuesTotal = slides.reduce((sum, s) => sum + s.issues.length, 0);
    const more = deck.count > MAX_SLIDES_PER_CALL && !args.slides
      ? `A peça tem ${deck.count} slides; peça os outros em seguida (slides: [7, 8, ...]).`
      : '';
    const text = [
      `${post.name ?? '(sem nome)'}: ${toRender.length} slide(s) renderizado(s) em ${deck.width}x${deck.height}. As imagens vêm abaixo, na ordem: ${toRender.join(', ')}.`,
      issuesTotal === 0
        ? 'Conferência medida: nenhum problema encontrado.'
        : `Conferência medida: ${issuesTotal} problema(s). Corrija antes de entregar:`,
      ...slides.flatMap((s) => s.issues.map((i) => `- Slide ${s.index} · ${i.kind}: "${i.text}" (${i.detail})`)),
      notRendered.length ? `Não existem nesta peça: ${notRendered.join(', ')}.` : '',
      more,
      'Agora olhe cada imagem e responda, slide a slide:',
      ...VISUAL_CHECKLIST.map((c) => `- ${c}`),
    ]
      .filter(Boolean)
      .join('\n');

    return {
      text,
      images,
      structured: {
        postId: post.id,
        width: deck.width,
        height: deck.height,
        slideCount: deck.count,
        slides,
        issuesTotal,
        notRendered,
        checklist: [...VISUAL_CHECKLIST],
      },
    };
  },
};
