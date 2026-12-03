/**
 * Desfazer e refazer do editor.
 *
 * Cada alteração feita nesta sessão vira uma entrada com o que é preciso para voltar atrás:
 *  - mudança DENTRO de um slide (IA, texto, código, foto): o slide de antes e o de depois;
 *  - mudança na ESTRUTURA do deck (duplicar, excluir, mover): a operação inversa.
 * Desfazer sempre tira a última entrada, então os índices guardados continuam valendo: quando uma
 * entrada é desfeita, tudo que veio depois dela já foi desfeito antes.
 *
 * O histórico é da sessão. Para voltar a um ponto de outro dia existe a aba Versões.
 */
export interface SlideSnapshot {
  html: string;
  css?: string;
}

export type StructureOp =
  | { op: 'duplicate'; index: number }
  | { op: 'delete'; index: number }
  | { op: 'move'; index: number; to: number }
  | { op: 'insert'; index: number; slide: SlideSnapshot; live?: unknown; motion?: unknown };

export type HistoryEntry =
  | { kind: 'slide'; label: string; index: number; before: SlideSnapshot; after: SlideSnapshot }
  | { kind: 'structure'; label: string; undo: StructureOp; redo: StructureOp };

export interface EditHistory {
  past: HistoryEntry[];
  future: HistoryEntry[];
}

export const EMPTY_HISTORY: EditHistory = { past: [], future: [] };
/** Slides inteiros ficam na memória: o teto evita que uma sessão longa cresça sem fim. */
export const MAX_HISTORY = 50;

const sameSlide = (a: SlideSnapshot, b: SlideSnapshot) => a.html === b.html && (a.css ?? '') === (b.css ?? '');

/** Uma alteração nova apaga o "refazer": o futuro que existia não vale mais. */
export function pushEntry(history: EditHistory, entry: HistoryEntry): EditHistory {
  if (entry.kind === 'slide' && sameSlide(entry.before, entry.after)) return history;
  return { past: [...history.past, entry].slice(-MAX_HISTORY), future: [] };
}

export function takeUndo(history: EditHistory): { entry: HistoryEntry; next: EditHistory } | null {
  const entry = history.past[history.past.length - 1];
  if (!entry) return null;
  return { entry, next: { past: history.past.slice(0, -1), future: [...history.future, entry] } };
}

export function takeRedo(history: EditHistory): { entry: HistoryEntry; next: EditHistory } | null {
  const entry = history.future[history.future.length - 1];
  if (!entry) return null;
  return { entry, next: { past: [...history.past, entry], future: history.future.slice(0, -1) } };
}

/** O que o deck tinha na posição, para um slide excluído poder voltar inteiro. */
export interface RemovedSlide {
  slide: SlideSnapshot;
  live?: unknown;
  motion?: unknown;
}

/**
 * A operação que desfaz `op`. `removed` é obrigatório para `delete`: sem o slide que saiu não há
 * como devolvê-lo.
 */
export function inverseOf(op: StructureOp, removed?: RemovedSlide): StructureOp {
  switch (op.op) {
    case 'duplicate':
      return { op: 'delete', index: op.index + 1 };
    case 'move':
      return { op: 'move', index: op.to, to: op.index };
    case 'insert':
      return { op: 'delete', index: op.index };
    case 'delete': {
      if (!removed) throw new Error('inverseOf(delete) precisa do slide removido');
      return {
        op: 'insert',
        index: op.index,
        slide: { html: removed.slide.html, ...(removed.slide.css ? { css: removed.slide.css } : {}) },
        ...(isNonEmptyRecord(removed.live) ? { live: removed.live } : {}),
        ...(isNonEmptyRecord(removed.motion) ? { motion: removed.motion } : {}),
      };
    }
  }
}

function isNonEmptyRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length > 0;
}

/** O slide que deve ficar selecionado depois de aplicar a operação. */
export function focusAfter(op: StructureOp, slideCountAfter: number): number {
  const last = Math.max(0, slideCountAfter - 1);
  if (op.op === 'duplicate') return Math.min(op.index + 1, last);
  if (op.op === 'move') return Math.min(op.to, last);
  return Math.min(op.index, last);
}
