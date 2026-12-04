import { describe, it, expect, vi } from 'vitest';
import {
  buildReviewFixInstruction,
  MAX_ROUND_EDITS,
  runReviewCorrectionRound,
} from '../../agents/reviewer/correctionRound';
import type { ReviewDeviation, ReviewResult } from '../../agents/reviewer/index';
import { withMustSee } from '../../agents/reviewer/index';

const slides = (n: number) => Array.from({ length: n }, (_, i) => ({ html: `<div>slide ${i}</div>` }));
const desvio = (slideIndex: number, severity: ReviewDeviation['severity'], description = `problema ${slideIndex}`): ReviewDeviation => ({
  type: 'visual', severity, slideIndex, description, fix: `conserto ${slideIndex}`,
});
const reprovado = (deviations: ReviewDeviation[], score = 45): ReviewResult => ({
  approved: false, score, deviations, feedback: 'reprovado',
});
const aprovado: ReviewResult = { approved: true, score: 88, deviations: [], feedback: 'ok' };
const editaMarcando = vi.fn(async (s: { html: string }, _instr: string, i: number) => ({ html: `${s.html}<!--corrigido ${i}-->` }));

describe('rodada de correção depois do revisor', () => {
  it('caso Solace: reprovado → corrige os slides graves e a segunda revisão vê esses slides', async () => {
    const reReview = vi.fn(async () => aprovado);
    const r = await runReviewCorrectionRound({
      slides: slides(11),
      review: reprovado([desvio(1, 'critical', 'foto de outra pessoa'), desvio(4, 'major'), desvio(7, 'minor')]),
      editSlide: editaMarcando,
      reReview,
    });

    expect(r.corrected).toEqual([1, 4]);
    expect(r.slides[1]!.html).toContain('corrigido 1');
    expect(r.slides[7]!.html).not.toContain('corrigido');
    expect(reReview).toHaveBeenCalledWith(r.slides, [1, 4]);
    expect(r.review).toBe(aprovado);
    expect(r.firstScore).toBe(45);
  });

  it('aprovado: não mexe e não chama ninguém', async () => {
    const editSlide = vi.fn();
    const reReview = vi.fn();
    const r = await runReviewCorrectionRound({ slides: slides(3), review: aprovado, editSlide, reReview });
    expect(r.corrected).toEqual([]);
    expect(editSlide).not.toHaveBeenCalled();
    expect(reReview).not.toHaveBeenCalled();
  });

  it('só problemas leves: não gasta edição', async () => {
    const editSlide = vi.fn();
    const r = await runReviewCorrectionRound({ slides: slides(3), review: reprovado([desvio(0, 'minor')]), editSlide, reReview: vi.fn() });
    expect(editSlide).not.toHaveBeenCalled();
    expect(r.review.approved).toBe(false);
  });

  it('um slide por vez com o desvio mais grave, críticos primeiro, no máximo o teto', async () => {
    const editSlide = vi.fn(async (s: { html: string }) => ({ html: `${s.html}!` }));
    const muitos = Array.from({ length: 12 }, (_, i) => desvio(i, i >= 10 ? 'critical' : 'major'));
    const r = await runReviewCorrectionRound({
      slides: slides(12),
      review: reprovado([...muitos, desvio(3, 'critical', 'o pior do slide 4')]),
      editSlide,
      reReview: vi.fn(async () => aprovado),
    });
    expect(editSlide).toHaveBeenCalledTimes(MAX_ROUND_EDITS);
    expect(r.corrected).toContain(10);
    expect(r.corrected).toContain(11);
    const instrucaoSlide4 = editSlide.mock.calls.find((c) => c[2] === 3)?.[1];
    expect(instrucaoSlide4).toContain('o pior do slide 4');
  });

  it('edição que falha ou que o filtro recusa: o slide anterior fica', async () => {
    const editSlide = vi.fn(async (s: { html: string }, _i: string, idx: number) => {
      if (idx === 0) throw new Error('modelo fora');
      return { html: `${s.html} novo` };
    });
    const reReview = vi.fn(async () => aprovado);
    const r = await runReviewCorrectionRound({
      slides: slides(3),
      review: reprovado([desvio(0, 'critical'), desvio(1, 'major'), desvio(2, 'major')]),
      editSlide,
      reReview,
      acceptEdit: (_antes, _depois, i) => i !== 2,
    });
    expect(r.corrected).toEqual([1]);
    expect(r.slides[0]!.html).toBe('<div>slide 0</div>');
    expect(r.slides[2]!.html).toBe('<div>slide 2</div>');
  });

  it('nenhuma edição aproveitada: não faz a segunda revisão', async () => {
    const reReview = vi.fn();
    const r = await runReviewCorrectionRound({
      slides: slides(2),
      review: reprovado([desvio(0, 'critical')]),
      editSlide: vi.fn(async () => { throw new Error('x'); }),
      reReview,
    });
    expect(reReview).not.toHaveBeenCalled();
    expect(r.corrected).toEqual([]);
  });

  it('segunda revisão falhou: os slides corrigidos ficam e o veredito continua o da primeira', async () => {
    const primeira = reprovado([desvio(0, 'critical')]);
    const r = await runReviewCorrectionRound({
      slides: slides(2),
      review: primeira,
      editSlide: editaMarcando,
      reReview: vi.fn(async () => { throw new Error('indisponível'); }),
    });
    expect(r.corrected).toEqual([0]);
    expect(r.reReviewFailed).toBe(true);
    expect(r.review).toBe(primeira);
  });

  it('cancelamento pelo usuário não é engolido', async () => {
    const cancel = new Error('Generation cancelled by user');
    await expect(runReviewCorrectionRound({
      slides: slides(2),
      review: reprovado([desvio(0, 'critical')]),
      editSlide: vi.fn(async () => { throw cancel; }),
      reReview: vi.fn(),
      isFatal: (e) => e === cancel,
    })).rejects.toBe(cancel);
  });

  it('a instrução manda manter o texto e traz o problema e a correção do revisor', () => {
    const t = buildReviewFixInstruction({ description: 'fundo creme no lugar do vinho', fix: 'fundo vinho #5a1e2b' });
    expect(t).toContain('fundo creme no lugar do vinho');
    expect(t).toContain('fundo vinho #5a1e2b');
    expect(t).toContain('Mantenha o texto exatamente como está');
  });
});

describe('withMustSee', () => {
  it('junta amostra e obrigatórios válidos, sem repetir e em ordem', () => {
    expect(withMustSee([0, 5, 10], [5, 3, -1, 11, 2.5], 11)).toEqual([0, 3, 5, 10]);
    expect(withMustSee([0, 1], undefined, 2)).toEqual([0, 1]);
  });
});
