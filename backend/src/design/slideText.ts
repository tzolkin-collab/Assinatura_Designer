import { JSDOM } from 'jsdom';
import { z } from 'zod';
import prisma from '../infra/prisma.js';
import { createError } from '../middleware/errorHandler.js';
import { applySlideCode, type AppliedSlide } from './slideEdit.js';

/**
 * Edição de TEXTO direto no palco do editor, sem IA.
 *
 * A pessoa dá dois cliques num texto do slide, digita e sai. O navegador manda só ONDE estava o
 * elemento (o caminho de índices a partir da raiz do slide), o texto que havia e o que ficou. O
 * servidor acha o elemento no HTML gravado, confere que é o mesmo e troca só o miolo dele: o resto
 * do slide não viaja do navegador, e o que chega passa pela mesma sanitização de qualquer edição.
 */
export const slideTextSchema = z.object({
  /** Índice de cada filho, da raiz do slide até o elemento. */
  path: z.array(z.number().int().min(0).max(2000)).min(1).max(40),
  /** O texto que o elemento tinha quando a edição começou: prova de que é o mesmo elemento. */
  before: z.string().max(20_000),
  /** O miolo novo do elemento (texto com <br> e marcações de linha, como <strong> e <span>). */
  html: z.string().min(1).max(40_000),
});
export type SlideTextEdit = z.infer<typeof slideTextSchema>;

/** O que pode existir dentro de um bloco de texto. O resto vira o próprio texto de dentro. */
const INLINE = new Set(['BR', 'SPAN', 'STRONG', 'EM', 'B', 'I', 'U', 'SMALL', 'SUP', 'SUB', 'A', 'MARK']);
/** O navegador, ao editar, embrulha linha nova nestes: viram quebra de linha. */
const LINE_WRAPPERS = new Set(['DIV', 'P']);

const collapse = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/** Limpa o que o campo editável do navegador produz: só texto e marcação de linha sobrevivem. */
export function cleanEditedInner(doc: Document, html: string): DocumentFragment {
  const tpl = doc.createElement('template');
  tpl.innerHTML = html;
  const frag = tpl.content;
  // De dentro para fora, para desembrulhar o filho antes do pai.
  for (const el of [...frag.querySelectorAll('*')].reverse()) {
    if (INLINE.has(el.tagName)) {
      el.removeAttribute('contenteditable');
      el.removeAttribute('spellcheck');
      continue;
    }
    const parent = el.parentNode;
    if (!parent) continue;
    if (LINE_WRAPPERS.has(el.tagName) && el.previousSibling) parent.insertBefore(doc.createElement('br'), el);
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  }
  // Quebra sobrando no fim é resto do campo editável, não decisão de quem escreveu.
  while (frag.lastChild && frag.lastChild.nodeType === 1 && (frag.lastChild as Element).tagName === 'BR') {
    frag.removeChild(frag.lastChild);
  }
  return frag;
}

/** Parte pura: devolve o HTML novo do slide, ou `null` quando o elemento não é mais o mesmo. */
export function replaceSlideText(slideHtml: string, edit: SlideTextEdit): string | null {
  const dom = new JSDOM(`<!doctype html><body><div class="slide-root">${slideHtml}</div></body>`);
  const doc = dom.window.document;
  const root = doc.querySelector('.slide-root');
  if (!root) return null;

  let el: Element = root;
  for (const i of edit.path) {
    const child = el.children[i];
    if (!child) return null;
    el = child;
  }
  if (el === root || el.closest('svg')) return null;
  // O slide pode ter mudado por outro caminho (IA, outra aba) entre o clique e a gravação.
  if (collapse(el.textContent) !== collapse(edit.before)) return null;

  const frag = cleanEditedInner(doc, edit.html);
  if (!collapse(frag.textContent)) return null;
  el.replaceChildren(frag);
  return root.innerHTML;
}

export async function applySlideText(input: {
  postId: string;
  index: number;
  edit: SlideTextEdit;
  userId?: string;
}): Promise<AppliedSlide> {
  const row = await prisma.slide.findFirst({
    where: { postId: input.postId, position: input.index },
    select: { contentJson: true },
  });
  const current = (row?.contentJson ?? null) as { html?: unknown; css?: unknown } | null;
  if (!current || typeof current.html !== 'string') throw createError(404, 'Slide não encontrado');

  const html = replaceSlideText(current.html, input.edit);
  if (html === null) {
    throw createError(409, 'O slide mudou desde que você começou a editar. Recarregue a página e edite de novo.');
  }

  return applySlideCode({
    postId: input.postId,
    index: input.index,
    html,
    css: typeof current.css === 'string' ? current.css : undefined,
    userId: input.userId,
    source: 'EDITOR',
    label: `Antes da edição de texto do slide ${input.index + 1}`,
  });
}
