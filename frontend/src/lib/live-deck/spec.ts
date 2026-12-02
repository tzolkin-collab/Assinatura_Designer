/**
 * Roteiro de movimento da apresentação ao vivo (`content.live`).
 *
 * É DADO, não código: para cada slide, quais elementos entram, com que efeito e em que
 * tempo, o que só aparece por clique (builds) e como ele nasce do slide anterior. Quem
 * interpreta é `public/live-deck/runtime.js`, dentro de um iframe isolado. As curvas são
 * fixas no runtime; aqui não existe campo de easing, e isso é de propósito.
 *
 * Tudo que vem do banco passa por `normalizeLiveDeck` antes de chegar ao iframe: campo
 * desconhecido some, número sai do intervalo e volta ao limite, texto tem teto.
 */

export const LIVE_FX = [
  'lines', // título sobe de dentro da própria linha (máscara por linha, quebra no <br>)
  'rise', // sobe alguns px e aparece
  'fade', // só aparece
  'slide', // entra de um lado
  'wipe', // cortina de um lado
  'reveal', // coluna nasce de baixo, com folga para glifo que passa da caixa
  'settle', // foto assenta (sai de um leve zoom)
  'bar', // faixa cresce de um lado
  'lift', // número/palavra sobe de dentro da caixa
  'draw', // traço SVG é desenhado
  'pop', // cresce de um ponto
  'track', // letras se abrem até o espaçamento original
  'pan', // foto de fundo desliza até o enquadramento
] as const;
export type LiveFx = (typeof LIVE_FX)[number];

export const LIVE_SIDES = ['left', 'right', 'top', 'bottom'] as const;
export type LiveSide = (typeof LIVE_SIDES)[number];

export const LIVE_TRANSITIONS = ['wipe', 'cut', 'carry', 'collapse'] as const;
export type LiveTransitionKind = (typeof LIVE_TRANSITIONS)[number];

export interface LiveStep {
  fx: LiveFx;
  /** Seletor CSS dentro do slide. */
  target: string;
  /** Segundos depois do início da cena. */
  at?: number;
  /** Duração em segundos; sem ela vale a do efeito. */
  dur?: number;
  /** Vários alvos: em onda (atrasos que encolhem) ou juntos. */
  each?: 'wave' | 'together';
  order?: 'reverse';
  from?: LiveSide;
  /** Distância em px (rise, slide, wipe), em % (settle, pan). */
  amount?: number;
  /** Origem do pop ("450 410" em SVG, "50% 100%" em HTML). */
  origin?: string;
}

export interface LiveTransition {
  kind: LiveTransitionKind;
  /** carry/collapse: elemento do slide ANTERIOR que viaja. */
  from?: string;
  /** carry: onde ele chega no slide novo (sem isto, o mesmo seletor). */
  to?: string;
  /** collapse: elemento do slide novo onde ele se recolhe… */
  into?: string;
  /** …e o ponto dentro dele, em fração da largura e da altura. */
  point?: [number, number];
  /** Elementos do slide anterior que saem de cena. */
  exit?: string;
  /** carry/collapse: o que entra no slide novo (no lugar de `enter`). */
  steps?: LiveStep[];
}

export interface LiveSlide {
  enter?: LiveStep[];
  /** Cada build é um clique. */
  builds?: LiveStep[][];
  in?: LiveTransition;
  /** CSS extra do slide, só para o modo ao vivo. */
  css?: string;
}

export interface LiveDeck {
  version: 1;
  slides: LiveSlide[];
}

const MAX_STEPS = 40;
const MAX_BUILDS = 8;
const MAX_SELECTOR = 300;
const MAX_CSS = 6000;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}
function num(v: unknown, lo: number, hi: number): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : undefined;
}
function selector(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  return s && s.length <= MAX_SELECTOR ? s : undefined;
}
/** CSS de um slide: sem fechar a tag <style>, sem @import e sem url com esquema perigoso. */
export function sanitizeLiveCss(v: unknown): string | undefined {
  if (typeof v !== 'string' || !v.trim()) return undefined;
  return v
    .slice(0, MAX_CSS)
    .replace(/<\/?\s*style/gi, '')
    .replace(/<\//g, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/(javascript|vbscript)\s*:/gi, '');
}

function clean<T>(obj: T): T {
  for (const k of Object.keys(obj as object)) {
    if ((obj as Record<string, unknown>)[k] === undefined) delete (obj as Record<string, unknown>)[k];
  }
  return obj;
}

export function normalizeStep(raw: unknown): LiveStep | null {
  if (!isRecord(raw)) return null;
  const fx = oneOf(raw.fx, LIVE_FX);
  const target = selector(raw.target);
  if (!fx || !target) return null;
  const origin = typeof raw.origin === 'string' && /^[\d.%\s-]{1,40}$/.test(raw.origin) ? raw.origin.trim() : undefined;
  return clean({
    fx,
    target,
    at: num(raw.at, 0, 10),
    dur: num(raw.dur, 0.15, 4),
    each: oneOf(raw.each, ['wave', 'together'] as const),
    order: raw.order === 'reverse' ? ('reverse' as const) : undefined,
    from: oneOf(raw.from, LIVE_SIDES),
    amount: num(raw.amount, 0, 400),
    origin,
  });
}

function normalizeSteps(raw: unknown): LiveStep[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const steps = raw.slice(0, MAX_STEPS).map(normalizeStep).filter((s): s is LiveStep => s !== null);
  return steps.length ? steps : undefined;
}

function normalizeTransition(raw: unknown): LiveTransition | undefined {
  if (!isRecord(raw)) return undefined;
  const kind = oneOf(raw.kind, LIVE_TRANSITIONS);
  if (!kind) return undefined;
  const point = Array.isArray(raw.point) && raw.point.length === 2
    ? ([num(raw.point[0], 0, 1) ?? 0.5, num(raw.point[1], 0, 1) ?? 0.5] as [number, number])
    : undefined;
  return clean({
    kind,
    from: selector(raw.from),
    to: selector(raw.to),
    into: selector(raw.into),
    point,
    exit: selector(raw.exit),
    steps: normalizeSteps(raw.steps),
  });
}

/** `null` quando não há roteiro utilizável: a peça segue no player comum. */
export function normalizeLiveDeck(raw: unknown, slideCount: number): LiveDeck | null {
  if (!isRecord(raw) || !Array.isArray(raw.slides) || slideCount <= 0) return null;
  const slides: LiveSlide[] = [];
  for (let i = 0; i < slideCount; i++) {
    const s = raw.slides[i];
    if (!isRecord(s)) {
      slides.push({});
      continue;
    }
    const builds = Array.isArray(s.builds)
      ? s.builds.slice(0, MAX_BUILDS).map(normalizeSteps).filter((b): b is LiveStep[] => !!b)
      : [];
    slides.push(clean({
      enter: normalizeSteps(s.enter),
      builds: builds.length ? builds : undefined,
      in: normalizeTransition(s.in),
      css: sanitizeLiveCss(s.css),
    }));
  }
  const hasMotion = slides.some((s) => s.enter || s.builds || s.in);
  return hasMotion ? { version: 1, slides } : null;
}
