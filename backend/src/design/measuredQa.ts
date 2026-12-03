import { parseFontRefs, toDataUriFaces } from '../brand/customFonts.js';
import { scanHtmlLayout } from '../export/htmlRaster.js';
import { logger } from '../infra/logger.js';
import { buildSlideDocument, type HtmlDesignContent } from './htmlDesign.js';

// Conferência medida no render (Chromium, depois do layout e das fontes). É a mesma régua para os
// dois caminhos: o agente externo a recebe em `render_slides` e a geração do próprio Designer a
// soma à crítica do revisor, que sozinho só dá uma nota.

/**
 * Conferência OBJETIVA, medida no Chromium depois do layout e das fontes. Roda na página do slide.
 * Só aponta o que dá para medir sem opinião: texto fora do canvas, texto cortado pela caixa, texto
 * sobre texto e letra pequena demais. Composição e gosto ficam com o checklist visual.
 */
export const QA_SCRIPT = String.raw`(() => {
  const W = window.innerWidth, H = window.innerHeight;
  const root = document.querySelector('.slide-root') || document.body;
  // Página A4 em pé é lida de perto, impressa ou em PDF: rodapé de 8 pt é legível. Slide é lido de longe.
  const a4 = H / W > 1.39 && H / W < 1.44;
  const minFont = Math.round(Math.min(W, H) * (a4 ? 0.012 : 0.0167));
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

export type MeasuredKind = 'fora_do_canvas' | 'texto_cortado' | 'texto_sobreposto' | 'letra_pequena';

export interface MeasuredIssue {
  slideIndex: number;
  kind: string;
  text: string;
  detail: string;
}

/** Teto de slides medidos por peça: acima disso a conferência atrasaria a entrega. */
export const MEASURED_QA_MAX_SLIDES = 60;

/**
 * Mede TODOS os slides (não uma amostra). Um slide que não renderiza sai da conferência sem
 * derrubar as outras; a função nunca lança.
 */
export async function measureDeck(content: HtmlDesignContent): Promise<MeasuredIssue[]> {
  const total = Math.min(content.slides.length, MEASURED_QA_MAX_SLIDES);
  if (total === 0) return [];
  let ownFaces: Awaited<ReturnType<typeof toDataUriFaces>>;
  try {
    ownFaces = await toDataUriFaces(parseFontRefs(content.fontFaces));
  } catch (err) {
    logger.warn('Conferência medida: fontes próprias indisponíveis; nada foi medido', { error: (err as Error).message });
    return [];
  }
  // Em blocos de 4 (a simultaneidade do rasterizador): mandar tudo de uma vez deixa os últimos na
  // fila até estourar o prazo de carregamento.
  const perSlide: MeasuredIssue[][] = [];
  for (let start = 0; start < total; start += 4) {
    const indexes = Array.from({ length: Math.min(4, total - start) }, (_, k) => start + k);
    perSlide.push(...(await Promise.all(indexes.map((i) => measureSlide(content, i, ownFaces)))));
  }
  return perSlide.flat();
}

async function measureSlide(
  content: HtmlDesignContent,
  i: number,
  ownFaces: Awaited<ReturnType<typeof toDataUriFaces>>,
): Promise<MeasuredIssue[]> {
  try {
    const found = await scanHtmlLayout<Array<{ kind: string; text: string; detail: string }> | null>(
      buildSlideDocument(content.slides[i]!, content.fonts, content.width, content.height, ownFaces),
      { width: content.width, height: content.height },
      QA_SCRIPT,
    );
    return (Array.isArray(found) ? found : []).map((f) => ({ slideIndex: i, ...f }));
  } catch (err) {
    logger.warn('Conferência medida: slide não renderizou', { slideIndex: i, error: (err as Error).message });
    return [];
  }
}

export interface MeasuredDeviation {
  type: 'visual' | 'overflow';
  severity: 'minor' | 'major';
  slideIndex: number;
  description: string;
  fix: string;
}

const RULES: Record<string, { type: 'visual' | 'overflow'; severity: 'minor' | 'major'; what: string; fix: string }> = {
  fora_do_canvas: { type: 'overflow', severity: 'major', what: 'Texto fora da área do slide', fix: 'Trazer o texto para dentro do slide: diminuir o corpo, quebrar a linha ou reduzir o bloco.' },
  texto_cortado: { type: 'overflow', severity: 'major', what: 'Texto cortado pela caixa', fix: 'Aumentar a caixa ou diminuir o texto até ele caber inteiro.' },
  // Menor: aspas decorativas e títulos com entrelinha apertada também se tocam de propósito.
  texto_sobreposto: { type: 'visual', severity: 'minor', what: 'Texto encostando em outro texto', fix: 'Se não for intencional, separar os dois blocos: mover um deles ou reduzir o tamanho.' },
  letra_pequena: { type: 'visual', severity: 'minor', what: 'Letra pequena demais', fix: 'Aumentar o corpo até o mínimo legível deste formato.' },
};

/**
 * Converte o que foi medido em desvios no formato do revisor, um por slide e por tipo (o mesmo
 * problema repetido em dez linhas do mesmo slide vira uma linha só, com a contagem).
 */
export function measuredToDeviations(issues: MeasuredIssue[]): MeasuredDeviation[] {
  const groups = new Map<string, MeasuredIssue[]>();
  for (const issue of issues) {
    if (!RULES[issue.kind]) continue;
    const key = `${issue.slideIndex}:${issue.kind}`;
    groups.set(key, [...(groups.get(key) ?? []), issue]);
  }
  return [...groups.values()]
    .map((list) => {
      const first = list[0]!;
      const rule = RULES[first.kind]!;
      const mais = list.length > 1 ? ` (e mais ${list.length - 1} no mesmo slide)` : '';
      return {
        type: rule.type,
        severity: rule.severity,
        slideIndex: first.slideIndex,
        description: `${rule.what} (medido): "${first.text}", ${first.detail}${mais}.`,
        fix: rule.fix,
      };
    })
    .sort((a, b) => a.slideIndex - b.slideIndex);
}

/** Resumo de uma linha para o chat. Vazio quando nada foi encontrado. */
export function measuredSummary(deviations: MeasuredDeviation[]): string {
  if (deviations.length === 0) return '';
  const slides = [...new Set(deviations.map((d) => d.slideIndex + 1))].sort((a, b) => a - b);
  const onde = slides.length === 1 ? `no slide ${slides[0]}` : `nos slides ${slides.join(', ')}`;
  return `**Conferência medida:** encontrei ${deviations.length} ponto(s) ${onde}, medidos no render e não por opinião.`;
}
