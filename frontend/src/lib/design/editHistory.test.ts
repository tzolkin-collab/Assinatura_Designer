import { describe, expect, it } from 'vitest';
import {
  EMPTY_HISTORY,
  MAX_HISTORY,
  focusAfter,
  inverseOf,
  pushEntry,
  takeRedo,
  takeUndo,
  type HistoryEntry,
  type StructureOp,
} from './editHistory';

const slideEntry = (n: number): HistoryEntry => ({
  kind: 'slide',
  label: `edição ${n}`,
  index: 0,
  before: { html: `<p>${n - 1}</p>` },
  after: { html: `<p>${n}</p>` },
});

/** Um deck de mentira: aplica a operação numa lista de nomes, como o servidor faz com os slides. */
function apply(deck: string[], op: StructureOp): string[] {
  const next = deck.slice();
  if (op.op === 'duplicate') next.splice(op.index + 1, 0, next[op.index]!);
  else if (op.op === 'delete') next.splice(op.index, 1);
  else if (op.op === 'move') next.splice(op.to, 0, next.splice(op.index, 1)[0]!);
  else next.splice(op.index, 0, op.slide.html);
  return next;
}

describe('histórico de edição', () => {
  it('desfaz na ordem inversa e refaz na ordem original', () => {
    let h = pushEntry(pushEntry(EMPTY_HISTORY, slideEntry(1)), slideEntry(2));
    const u1 = takeUndo(h)!;
    expect(u1.entry.label).toBe('edição 2');
    const u2 = takeUndo(u1.next)!;
    expect(u2.entry.label).toBe('edição 1');
    expect(takeUndo(u2.next)).toBeNull();
    h = u2.next;
    const r1 = takeRedo(h)!;
    expect(r1.entry.label).toBe('edição 1');
    expect(takeRedo(r1.next)!.entry.label).toBe('edição 2');
  });

  it('uma alteração nova depois de desfazer apaga o refazer', () => {
    const h = takeUndo(pushEntry(pushEntry(EMPTY_HISTORY, slideEntry(1)), slideEntry(2)))!.next;
    const depois = pushEntry(h, slideEntry(3));
    expect(takeRedo(depois)).toBeNull();
    expect(depois.past.map((e) => e.label)).toEqual(['edição 1', 'edição 3']);
  });

  it('gravação que não mudou nada não entra no histórico', () => {
    const igual: HistoryEntry = { kind: 'slide', label: 'x', index: 0, before: { html: '<p>a</p>' }, after: { html: '<p>a</p>', css: '' } };
    expect(pushEntry(EMPTY_HISTORY, igual)).toBe(EMPTY_HISTORY);
  });

  it('tem teto: as entradas mais antigas saem', () => {
    let h = EMPTY_HISTORY;
    for (let i = 1; i <= MAX_HISTORY + 5; i++) h = pushEntry(h, slideEntry(i));
    expect(h.past).toHaveLength(MAX_HISTORY);
    expect(h.past[0]!.label).toBe('edição 6');
  });
});

describe('operação inversa da estrutura', () => {
  const deck = ['A', 'B', 'C', 'D'];

  it.each<[string, StructureOp]>([
    ['duplicar', { op: 'duplicate', index: 1 }],
    ['mover para frente', { op: 'move', index: 0, to: 3 }],
    ['mover para trás', { op: 'move', index: 3, to: 1 }],
    ['inserir', { op: 'insert', index: 2, slide: { html: 'X' } }],
  ])('%s e desfazer devolve o deck como estava', (_nome, op) => {
    expect(apply(apply(deck, op), inverseOf(op))).toEqual(deck);
  });

  it('excluir e desfazer devolve o slide no mesmo lugar, com o movimento que ele tinha', () => {
    const op: StructureOp = { op: 'delete', index: 2 };
    const live = { enter: [{ fx: 'rise', target: '.s3-t' }] };
    const inv = inverseOf(op, { slide: { html: 'C', css: '.c{}' }, live, motion: {} });
    expect(apply(apply(deck, op), inv)).toEqual(deck);
    expect(inv).toEqual({ op: 'insert', index: 2, slide: { html: 'C', css: '.c{}' }, live });
  });

  it('excluir sem o slide removido é erro de programação, não silêncio', () => {
    expect(() => inverseOf({ op: 'delete', index: 0 })).toThrow();
  });

  it('o slide selecionado acompanha a operação', () => {
    expect(focusAfter({ op: 'duplicate', index: 1 }, 5)).toBe(2);
    expect(focusAfter({ op: 'move', index: 0, to: 3 }, 4)).toBe(3);
    expect(focusAfter({ op: 'delete', index: 3 }, 3)).toBe(2);
    expect(focusAfter({ op: 'delete', index: 0 }, 3)).toBe(0);
  });
});
