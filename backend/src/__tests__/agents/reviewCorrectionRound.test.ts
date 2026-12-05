import { describe, it, expect, vi } from 'vitest';
import {
  buildReviewFixInstruction,
  MAX_ROUND_EDITS,
  runReviewCorrectionRound,
} from '../../agents/reviewer/correctionRound';
import type { ReviewDeviation, ReviewResult } from '../../agents/reviewer/index';
import { resolveDeviationSlides, sampleSlideIndexes, withMustSee } from '../../agents/reviewer/index';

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

  it('segunda revisão com nota menor: desfaz a correção e volta o veredito original', async () => {
    const original = slides(11);
    const primeira = reprovado([desvio(1, 'major'), desvio(4, 'critical')], 45);
    const r = await runReviewCorrectionRound({
      slides: original,
      review: primeira,
      editSlide: editaMarcando,
      reReview: async () => reprovado([desvio(0, 'critical')], 35),
    });

    expect(r.reverted).toBe(true);
    expect(r.corrected).toEqual([]);
    expect(r.attempted).toEqual([1, 4]);
    expect(r.slides).toBe(original);
    expect(r.review).toBe(primeira);
    expect(r.firstDeviations).toEqual(primeira.deviations);
  });

  it('segunda revisão com a mesma nota ou maior: a correção fica', async () => {
    const r = await runReviewCorrectionRound({
      slides: slides(11),
      review: reprovado([desvio(4, 'major')], 45),
      editSlide: editaMarcando,
      reReview: async () => reprovado([desvio(6, 'major')], 45),
    });
    expect(r.reverted).toBe(false);
    expect(r.corrected).toEqual([4]);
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

describe('resolveDeviationSlides: o slide de cada desvio é a posição real no deck', () => {
  // Amostra real do deck da Solace: 8 de 11 slides.
  const vistos = sampleSlideIndexes(11, 8);
  const d = (extra: Record<string, unknown>) => ({ type: 'visual' as const, severity: 'major' as const, description: 'x', fix: 'y', ...extra });

  it('a amostra da Solace é a mesma nas duas revisões', () => {
    expect(vistos).toEqual([0, 1, 3, 4, 6, 7, 9, 10]);
  });

  it('caso Solace (formato antigo): índices de posição na amostra viram os slides certos', () => {
    // A 1ª revisão real devolveu 1,3,4,5,6,7 para as telas 2,5,7,8,10,11. O 5 não foi visto: é posição.
    const r = resolveDeviationSlides([1, 3, 4, 5, 6, 7].map((i) => d({ slideIndex: i })), vistos);
    expect(r.map((x) => x.slideIndex)).toEqual([1, 4, 6, 7, 9, 10]);
  });

  it('formato antigo já com os slides do rótulo: fica como veio', () => {
    // A 2ª revisão real devolveu 0,4,6,7,9,10, todos slides vistos.
    const r = resolveDeviationSlides([0, 4, 6, 7, 9, 10].map((i) => d({ slideIndex: i })), vistos);
    expect(r.map((x) => x.slideIndex)).toEqual([0, 4, 6, 7, 9, 10]);
  });

  it('número do rótulo e posição concordam: é esse slide', () => {
    const r = resolveDeviationSlides([d({ slideNumber: 5, imagePosition: 4 })], vistos);
    expect(r[0]!.slideIndex).toBe(4);
  });

  it('número e posição iguais mas sem bater com o rótulo: ele contou posições, vale a posição', () => {
    const r = resolveDeviationSlides([d({ slideNumber: 4, imagePosition: 4 })], vistos);
    expect(r[0]!.slideIndex).toBe(4); // imagem 4 = slide 5 do deck
    const r2 = resolveDeviationSlides([d({ slideNumber: 7, imagePosition: 7 })], vistos);
    expect(r2[0]!.slideIndex).toBe(9); // imagem 7 = slide 10 do deck
  });

  it('só o número do rótulo, ou só a posição: usa o que veio', () => {
    expect(resolveDeviationSlides([d({ slideNumber: 11 })], vistos)[0]!.slideIndex).toBe(10);
    expect(resolveDeviationSlides([d({ imagePosition: 2 })], vistos)[0]!.slideIndex).toBe(1);
    expect(resolveDeviationSlides([d({ slideNumber: '8' })], vistos)[0]!.slideIndex).toBe(7);
  });

  it('nada aproveitável: -1, e os campos crus não vazam', () => {
    const r = resolveDeviationSlides([d({ slideNumber: 99, imagePosition: 0 })], vistos);
    expect(r[0]!.slideIndex).toBe(-1);
    expect(r[0]).not.toHaveProperty('slideNumber');
    expect(r[0]).not.toHaveProperty('imagePosition');
  });

  it('deck inteiro visto: índice antigo fica como veio', () => {
    const todos = sampleSlideIndexes(6, 8);
    expect(resolveDeviationSlides([d({ slideIndex: 3 })], todos)[0]!.slideIndex).toBe(3);
  });
});
