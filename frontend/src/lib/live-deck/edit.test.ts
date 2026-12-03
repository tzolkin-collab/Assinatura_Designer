import { describe, expect, it } from 'vitest';
import {
  addBuild,
  addStep,
  groupsOf,
  moveStep,
  removeStep,
  selectorsOf,
  setSimpleTransition,
  updateStep,
} from './edit';
import { normalizeLiveDeck, type LiveDeck } from './spec';

const deck = (): LiveDeck => ({
  version: 1,
  slides: [
    {
      enter: [
        { fx: 'lines', target: '.s1-title' },
        { fx: 'rise', target: '.s1-body', at: 0.3 },
      ],
      builds: [[{ fx: 'fade', target: '.s1-note' }]],
    },
    { in: { kind: 'carry', from: '.s1-bar', steps: [{ fx: 'rise', target: '.s2-title' }] }, enter: [{ fx: 'fade', target: '.s2-title' }] },
    {},
  ],
});

describe('edição do roteiro de movimento', () => {
  it('trocar o efeito e o tempo muda só aquele passo e não mexe no original', () => {
    const d = deck();
    const next = updateStep(d, 0, { kind: 'enter' }, 1, { fx: 'fade', at: 0.6 });
    expect(next.slides[0]!.enter).toEqual([
      { fx: 'lines', target: '.s1-title' },
      { fx: 'fade', target: '.s1-body', at: 0.6 },
    ]);
    expect(d.slides[0]!.enter![1]).toEqual({ fx: 'rise', target: '.s1-body', at: 0.3 });
    expect(next.slides[1]).toBe(d.slides[1]);
  });

  it('limpar a duração tira o campo, em vez de gravar undefined', () => {
    const next = updateStep(updateStep(deck(), 0, { kind: 'enter' }, 0, { dur: 1.2 }), 0, { kind: 'enter' }, 0, { dur: undefined });
    expect(next.slides[0]!.enter![0]).toEqual({ fx: 'lines', target: '.s1-title' });
  });

  it('mover troca a ordem; na ponta não faz nada', () => {
    const next = moveStep(deck(), 0, { kind: 'enter' }, 1, -1);
    expect(next.slides[0]!.enter!.map((s) => s.target)).toEqual(['.s1-body', '.s1-title']);
    const d = deck();
    expect(moveStep(d, 0, { kind: 'enter' }, 0, -1)).toEqual(d);
  });

  it('tirar o último passo de um clique tira o clique', () => {
    const next = removeStep(deck(), 0, { kind: 'build', n: 0 }, 0);
    expect(next.slides[0]!.builds).toBeUndefined();
  });

  it('tirar todos os passos da entrada deixa o slide sem entrada', () => {
    const next = removeStep(removeStep(deck(), 0, { kind: 'enter' }, 0), 0, { kind: 'enter' }, 0);
    expect(next.slides[0]!.enter).toBeUndefined();
  });

  it('acrescentar entra depois do último passo, um pouco mais tarde', () => {
    const next = addStep(deck(), 0, { kind: 'enter' }, '.s1-photo');
    expect(next.slides[0]!.enter![2]).toEqual({ fx: 'rise', target: '.s1-photo', at: 0.45 });
    expect(addStep(deck(), 2, { kind: 'enter' }, '.s3-title').slides[2]!.enter).toEqual([{ fx: 'rise', target: '.s3-title' }]);
    const d = deck();
    expect(addStep(d, 0, { kind: 'enter' }, '   ')).toBe(d);
  });

  it('clique novo nasce com o elemento que revela', () => {
    expect(addBuild(deck(), 2, '.s3-note').slides[2]!.builds).toEqual([[{ fx: 'rise', target: '.s3-note' }]]);
  });

  it('transição que o agente roteirizou (carry) não é trocada pelo painel', () => {
    const d = deck();
    expect(setSimpleTransition(d, 1, 'cut')).toEqual(d);
    expect(setSimpleTransition(d, 0, 'cut').slides[0]!.in).toEqual({ kind: 'cut' });
  });

  it('com carry, a entrada que o painel mostra primeiro é a que toca (a da transição)', () => {
    const g = groupsOf(deck().slides[1]);
    expect(g.map((x) => x.group.kind)).toEqual(['in', 'enter']);
    expect(g[0]!.steps[0]!.target).toBe('.s2-title');
    expect(groupsOf(deck().slides[0]).map((x) => x.label)).toEqual(['Entrada', 'Clique 1']);
    expect(groupsOf(undefined)[0]!.steps).toEqual([]);
  });

  it('o que o painel produz passa pela mesma normalização do player', () => {
    let d = deck();
    d = updateStep(d, 0, { kind: 'enter' }, 0, { fx: 'rise', at: 0.2, dur: 0.8 });
    d = addStep(d, 2, { kind: 'enter' }, '.s3-title');
    d = addBuild(d, 2, '.s3-note', 'fade');
    expect(normalizeLiveDeck(d, 3)).toEqual(d);
  });

  it('lista as classes do slide como seletores, sem repetir', () => {
    expect(selectorsOf('<div class="s1-wrap a"><h1 class="s1-title a">x</h1><p class="w-1/2 s1-body">y</p></div>')).toEqual([
      '.s1-wrap', '.a', '.s1-title', '.s1-body',
    ]);
  });
});
