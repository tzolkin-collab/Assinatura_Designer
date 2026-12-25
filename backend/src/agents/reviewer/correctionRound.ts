import type { ReviewDeviation, ReviewResult } from './index.js';

// Rodada de correção depois do revisor.
//
// Até 04/12/2026 o revisor só dava a nota: no deck da Solace ele reprovou (45) apontando foto
// proibida, fundo trocado e composições ignoradas, e ninguém agiu sobre isso. Aqui os slides com
// problema grave voltam ao artista UMA vez, com a correção que o próprio revisor escreveu, e o deck
// passa por uma segunda revisão que vê esses slides. Uma rodada só, para o custo ficar previsível:
// o que continuar reprovado vai para a pessoa como rascunho, como antes.

export interface RoundSlide {
  html: string;
  css?: string;
}

export interface CorrectionRoundInput<S extends RoundSlide> {
  slides: S[];
  review: ReviewResult;
  /** Edita UM slide seguindo a instrução. Pode lançar: o slide anterior fica. */
  editSlide: (slide: S, instruction: string, slideIndex: number) => Promise<S>;
  /** Revisa de novo o deck corrigido, obrigatoriamente vendo os slides em `mustSee`. */
  reReview: (slides: S[], mustSee: number[]) => Promise<ReviewResult>;
  /** Filtro opcional: devolve false para descartar uma edição (ex.: estragou o texto aprovado). */
  acceptEdit?: (before: S, after: S, slideIndex: number) => boolean;
  /** Erros que não podem ser engolidos (cancelamento pelo usuário): sobem em vez de virar "slide anterior fica". */
  isFatal?: (err: unknown) => boolean;
}

export interface CorrectionRoundResult<S extends RoundSlide> {
  slides: S[];
  review: ReviewResult;
  /** Slides (0-based) trocados pela versão corrigida. */
  corrected: number[];
  /** Nota da primeira revisão, para contar a história no chat. */
  firstScore: number;
  /** Desvios da primeira revisão (a segunda os substitui em `review`), para o log comparar um a um. */
  firstDeviations: ReviewDeviation[];
  /**
   * A segunda revisão deu nota MENOR que a primeira: a correção foi desfeita e voltam os slides
   * e o veredito originais. `attempted` diz quais slides chegaram a ser editados.
   */
  reverted: boolean;
  attempted: number[];
  /** A segunda revisão falhou: os slides corrigidos ficam, o veredito é o da primeira. */
  reReviewFailed: boolean;
}

const GRAVE = new Set<ReviewDeviation['severity']>(['critical', 'major']);
/** Mesmo teto do ajuste manual pelo "Refazer" (MAX_REVIEW_EDITS em studio/tagExtract). */
export const MAX_ROUND_EDITS = 8;

/** Os desvios que justificam mexer no slide: graves e com slide válido. */
export function gravesToFix(deviations: ReadonlyArray<ReviewDeviation>, total: number): ReviewDeviation[] {
  return deviations.filter((d) => GRAVE.has(d.severity) && Number.isInteger(d.slideIndex) && d.slideIndex >= 0 && d.slideIndex < total);
}

/** Instrução para o artista: o problema e a correção do revisor, sem licença para mexer no resto. */
export function buildReviewFixInstruction(deviation: Pick<ReviewDeviation, 'description' | 'fix'>): string {
  const problema = deviation.description?.trim();
  const correcao = deviation.fix?.trim();
  return [
    problema ? `A revisão de arte apontou neste slide: ${problema}` : '',
    correcao ? `Corrija assim: ${correcao}` : '',
    'Mantenha o texto exatamente como está (mesmas palavras, sem acrescentar nem tirar). Não troque fotos por outras e não mude o que a revisão não apontou.',
  ].filter(Boolean).join('\n');
}

export async function runReviewCorrectionRound<S extends RoundSlide>(
  input: CorrectionRoundInput<S>,
): Promise<CorrectionRoundResult<S>> {
  const firstScore = input.review.score;
  const firstDeviations = input.review.deviations ?? [];
  const unchanged = (attempted: number[] = [], reverted = false): CorrectionRoundResult<S> => ({
    slides: input.slides, review: input.review, corrected: [], firstScore, firstDeviations, reReviewFailed: false, reverted, attempted,
  });
  if (input.review.approved) return unchanged();

  // Um desvio por slide (o mais grave), críticos primeiro, no máximo MAX_ROUND_EDITS slides.
  const porSlide = new Map<number, ReviewDeviation>();
  for (const d of gravesToFix(input.review.deviations ?? [], input.slides.length)) {
    const atual = porSlide.get(d.slideIndex);
    if (!atual || (d.severity === 'critical' && atual.severity !== 'critical')) porSlide.set(d.slideIndex, d);
  }
  const alvos = [...porSlide.values()]
    .sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical') || a.slideIndex - b.slideIndex)
    .slice(0, MAX_ROUND_EDITS);
  if (alvos.length === 0) return unchanged();

  const slides = [...input.slides];
  const corrected: number[] = [];
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(3, alvos.length) }, async () => {
    while (cursor < alvos.length) {
      const alvo = alvos[cursor++]!;
      const i = alvo.slideIndex;
      try {
        const novo = await input.editSlide(slides[i]!, buildReviewFixInstruction(alvo), i);
        if (!novo.html?.trim()) continue;
        if (input.acceptEdit && !input.acceptEdit(slides[i]!, novo, i)) continue;
        slides[i] = novo;
        corrected.push(i);
      } catch (err) {
        if (input.isFatal?.(err)) throw err;
        // Edição falhou: o slide anterior fica e o desvio segue na análise.
      }
    }
  }));
  corrected.sort((a, b) => a - b);
  if (corrected.length === 0) return unchanged();

  let review: ReviewResult;
  try {
    review = await input.reReview(slides, corrected);
  } catch (err) {
    if (input.isFatal?.(err)) throw err;
    return { slides, review: input.review, corrected, firstScore, firstDeviations, reReviewFailed: true, reverted: false, attempted: corrected };
  }
  // Nunca entregar pior do que antes: se a segunda revisão piorou a nota, a correção sai.
  if (!review.approved && review.score < firstScore) return unchanged(corrected, true);
  return { slides, review, corrected, firstScore, firstDeviations, reReviewFailed: false, reverted: false, attempted: corrected };
}
