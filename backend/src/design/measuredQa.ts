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

/**
 * Medições a mais, só da geração do próprio Designer (o agente externo continua recebendo QA_SCRIPT):
 * margem (texto colado na borda do slide) e contraste (texto sobre cor chapada com pouca diferença).
 * Contraste só é medido quando o fundo é uma cor sólida conhecida: sobre foto, degradê ou imagem não
 * dá para medir sem opinião, então fica de fora em vez de acusar errado.
 */
export const EXTRA_QA_SCRIPT = String.raw`(() => {
  const W = window.innerWidth, H = window.innerHeight;
  const root = document.querySelector('.slide-root') || document.body;
  const base = Math.min(W, H);
  const minMargin = Math.round(base * 0.02);
  const issues = [];
  const snip = (el) => (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const parse = (c) => {
    const m = /rgba?\(([^)]+)\)/.exec(c || '');
    if (!m) return null;
    const p = m[1].split(/[,\s\/]+/).filter(Boolean).map(Number);
    if (p.length < 3 || p.slice(0, 3).some((n) => Number.isNaN(n))) return null;
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 && !Number.isNaN(p[3]) ? p[3] : 1 };
  };
  const lum = (c) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  // Fundo sólido sob o elemento, ou null quando não dá para saber (imagem, degradê, filtro, mistura).
  const solidBehind = (el, cx, cy) => {
    const stack = document.elementsFromPoint(cx, cy);
    const layers = [];
    for (const node of stack) {
      const tag = node.tagName.toLowerCase();
      const cs = getComputedStyle(node);
      if (tag === 'img' || tag === 'video' || tag === 'canvas' || tag === 'svg' || node.closest('svg')) { if (node !== el && !el.contains(node)) return null; continue; }
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
      if (cs.mixBlendMode !== 'normal' || (cs.backdropFilter && cs.backdropFilter !== 'none') || (cs.filter && cs.filter !== 'none')) return null;
      const bg = parse(cs.backgroundColor);
      if (!bg || bg.a === 0) continue;
      const op = Number(cs.opacity);
      layers.push({ ...bg, a: bg.a * (Number.isNaN(op) ? 1 : op) });
      if (bg.a === 1 && op === 1) break;
    }
    let color = { r: 255, g: 255, b: 255, a: 1 };
    for (let i = layers.length - 1; i >= 0; i--) color = over(layers[i], color);
    return color;
  };
  const own = [...root.querySelectorAll('*')].filter((el) => {
    if (el.closest('svg')) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return false;
    return [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  });
  for (const el of own) {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.left < 0 || r.top < 0 || r.right > W || r.bottom > H) continue; // já acusado como fora do canvas
    const text = snip(el);
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize) || 0;
    const gap = Math.min(r.left, r.top, W - r.right, H - r.bottom);
    // Texto gigante encostando na borda é recurso de composição; margem vale para texto de leitura.
    if (gap < minMargin && size < base * 0.08) {
      issues.push({ kind: 'margem_apertada', text, detail: 'a ' + Math.round(gap) + 'px da borda; o respiro mínimo neste formato é ' + minMargin + 'px' });
    }
    // Opacidade acumulada dos ancestrais: marca d'água e numeral decorativo são fracos de propósito.
    let opacity = 1;
    for (let a = el; a && a !== document.body; a = a.parentElement) opacity *= Number(getComputedStyle(a).opacity) || 1;
    const fg = parse(cs.color);
    if (!fg || opacity < 0.9 || fg.a < 0.9 || size >= base * 0.08) continue;
    if (cs.webkitTextFillColor && parse(cs.webkitTextFillColor) && parse(cs.webkitTextFillColor).a < 0.9) continue;
    if (cs.backgroundClip === 'text' || cs.webkitBackgroundClip === 'text') continue;
    const bg = solidBehind(el, (r.left + r.right) / 2, (r.top + r.bottom) / 2);
    if (!bg) continue;
    const l1 = lum(over(fg, bg)), l2 = lum(bg);
    const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    if (ratio < 2.5) issues.push({ kind: 'contraste_baixo', text, detail: 'texto ' + hex(over(fg, bg)) + ' sobre fundo ' + hex(bg) + ', contraste ' + ratio.toFixed(1) + ':1 (abaixo de 2,5:1 a leitura falha)' });
  }
  return issues.slice(0, 20);
})()`;

/** O que a geração do Designer mede: a régua comum mais margem e contraste. */
export const NATIVE_QA_SCRIPT = `(() => { const a = ${QA_SCRIPT}; let b = []; try { b = ${EXTRA_QA_SCRIPT}; } catch (e) { b = []; } return (a || []).concat(b || []); })()`;

export type MeasuredKind = 'fora_do_canvas' | 'texto_cortado' | 'texto_sobreposto' | 'letra_pequena' | 'margem_apertada' | 'contraste_baixo';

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
      NATIVE_QA_SCRIPT,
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
  margem_apertada: { type: 'visual', severity: 'minor', what: 'Texto colado na borda', fix: 'Afastar o texto da borda até o respiro mínimo do formato.' },
  contraste_baixo: { type: 'visual', severity: 'minor', what: 'Texto com pouco contraste', fix: 'Escurecer ou clarear o texto (ou o fundo) até a leitura ficar confortável, dentro da paleta do projeto.' },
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
