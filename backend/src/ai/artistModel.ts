import { config } from '../config.js';
import type { DesignFormat } from '../design/canvasSize.js';

// Modelo da ARTE por peça (pedido do Gustavo, 03/12/2026).
//
// O Designer recomenda o modelo do Gemini para cada peça e a pessoa decide na janela de ativação
// da IA. A medição que sustenta a recomendação está em docs/features/07_modelo_da_arte.md.
// Regras que este arquivo guarda:
//
//  1. A tela manda a OPÇÃO ('padrao' | 'alternativo'), nunca o nome de um modelo. Que modelo é
//     cada opção fica em config.models, com variável de ambiente: trocar de modelo é uma linha.
//  2. Sem opção recebida, vale o modelo padrão. O servidor nunca troca de modelo sozinho: a
//     pessoa só usa o outro modelo se o viu marcado na janela.
//  3. A opção fica PRESA à peça. Retomar uma pausa (amostra de estilo, imagens) e ajustar a peça
//     pronta usam o modelo em que ela começou: dois modelos no mesmo deck é o que mais aparece
//     (ver "tiers estéticos" em geminiRetry.ts).

/** 'padrao' = o modelo que o pipeline sempre usou. 'alternativo' = o outro modelo oferecido. */
export const ARTIST_CHOICES = ['padrao', 'alternativo'] as const;
export type ArtistChoice = (typeof ARTIST_CHOICES)[number];

/** Só as opções conhecidas passam. Qualquer outra coisa vinda da tela vira "sem opção". */
export function toArtistChoice(value: unknown): ArtistChoice | undefined {
  return (ARTIST_CHOICES as readonly unknown[]).includes(value) ? (value as ArtistChoice) : undefined;
}

/** O modelo de uma opção. Sem opção, o padrão. */
export function artistModelFor(choice?: ArtistChoice | null): string {
  return choice === 'alternativo' ? config.models.artistAlt : config.models.artist;
}

/** "gemini-3.1-pro-preview" vira "Gemini 3.1 Pro": o nome que a janela mostra segue o modelo configurado. */
export function prettyModelName(model: string): string {
  return model
    .replace(/-preview$/i, '')
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

const NOTES: Record<ArtistChoice, string> = {
  padrao: 'O modelo que o Designer usa hoje.',
  alternativo: 'Modelo mais novo.',
};

// ── A recomendação ──────────────────────────────────────────────────────────────

export interface PieceProfile {
  format?: DesignFormat | null;
  /** Quantos slides a peça vai ter, quando já existe um roteiro. */
  slides?: number | null;
}

export interface ArtistRecommendation {
  choice: ArtistChoice;
  /** Uma frase, para a janela. Diz só o que foi medido. */
  reason: string;
}

const DESIGN_FORMATS: readonly DesignFormat[] = ['presentation', 'carousel', 'single', 'story', 'reel', 'ebook'];

/** Formato vindo da tela: só os conhecidos. */
export function toDesignFormat(value: unknown): DesignFormat | undefined {
  return (DESIGN_FORMATS as readonly unknown[]).includes(value) ? (value as DesignFormat) : undefined;
}

const MULTI_SLIDE: readonly DesignFormat[] = ['presentation', 'carousel', 'ebook'];
const SINGLE_SLIDE: readonly DesignFormat[] = ['single', 'story'];

const FORMAT_NAME: Record<DesignFormat, string> = {
  presentation: 'Apresentação',
  carousel: 'Carrossel',
  ebook: 'E-book',
  single: 'Post único',
  story: 'Story',
  reel: 'Reels',
};

// O que a medição de 03/12/2026 mostrou, em uma frase por caso. Se a medição for refeita e o
// resultado mudar, mudam estas frases e a regra abaixo (e a tabela do documento).
// As frases usam o nome dos modelos como a janela os mostra. Valem para os modelos medidos: quem
// trocar um modelo por variável de ambiente precisa refazer a medição antes de confiar nelas.
const nameOf = (choice: ArtistChoice) => prettyModelName(artistModelFor(choice));
const whyOneSlide = () =>
  'No teste, o ' + nameOf('alternativo') + ' entregou o mesmo texto aprovado, mais rápido e por cerca de metade do custo.';
const whyManySlides = () =>
  'O ' + nameOf('padrao') + ' é o que já faz os decks do Designer. No teste de 3 slides os dois custaram o mesmo, e o ' +
  nameOf('alternativo') + ' ainda não foi testado em deck longo.';

/**
 * Que modelo recomendar para uma peça. Olha uma coisa só: quantos slides ela tem.
 *
 * Peça de um slide: o alternativo. Medido (uma amostra de cada): mesmo texto aprovado, sem texto
 * inventado, 26 s contra 43 s e US$ 0,043 contra US$ 0,088.
 *
 * Peça de vários slides: o padrão, por prudência e não por ter medido melhor. No deck de 3 slides
 * (duas amostras de cada) o custo foi igual e o alternativo saiu limpo nas duas, mas ele nunca
 * rodou no pipeline inteiro: vários lotes, imagens, 6 slides ou mais. Um deck real no alternativo
 * é o que falta para inverter esta linha. Detalhes e limites em docs/features/07_modelo_da_arte.md.
 */
export function recommendArtistModel(piece: PieceProfile): ArtistRecommendation {
  const slides = typeof piece.slides === 'number' && piece.slides > 0 ? Math.floor(piece.slides) : null;
  const format = piece.format ?? null;

  // A contagem real de slides vence o formato: um "post único" com roteiro de 4 slides é um deck.
  if (slides !== null && slides >= 2) {
    return { choice: 'padrao', reason: `São ${slides} slides. ${whyManySlides()}` };
  }
  if (slides === 1) {
    return { choice: 'alternativo', reason: `É uma peça de um slide só. ${whyOneSlide()}` };
  }
  if (format && MULTI_SLIDE.includes(format)) {
    return { choice: 'padrao', reason: `${FORMAT_NAME[format]} tem vários slides. ${whyManySlides()}` };
  }
  if (format && SINGLE_SLIDE.includes(format)) {
    return { choice: 'alternativo', reason: `${FORMAT_NAME[format]} é uma peça de um slide só. ${whyOneSlide()}` };
  }
  return { choice: 'padrao', reason: 'Ainda não dá para saber o tamanho da peça. Na dúvida, o modelo que o Designer já usa.' };
}

// ── A opção da geração ─────────────────────────────────────────────────────────

/**
 * Que opção um job de geração usa.
 *
 * Retomada de pausa (a capa ou parte da peça já existe) usa a opção em que a peça começou, mesmo
 * que a mensagem traga outra. Geração nova usa a que a pessoa deixou marcada na janela. Sem
 * nenhuma, `undefined`: o modelo padrão.
 */
export function artistChoiceForJob(input: {
  resume: boolean;
  pinned?: ArtistChoice | null;
  asked?: ArtistChoice | null;
}): ArtistChoice | undefined {
  if (input.resume && input.pinned) return input.pinned;
  return input.asked ?? undefined;
}

// ── O que a janela mostra ───────────────────────────────────────────────────────

/** O pedaço da conversa que diz que peça vem aí. Estrutural, para não acoplar este arquivo ao Redis. */
export interface PieceSessionView {
  artistChoice?: ArtistChoice | null;
  pendingPlan?: { format: DesignFormat; skeleton: unknown[] } | null;
  pendingStyleProof?: { format: DesignFormat; skeleton: unknown[] } | null;
  pendingImageCandidates?: { format: DesignFormat; enrichedSkeleton: unknown[] } | null;
  pendingPhotoRule?: { format: DesignFormat } | null;
  /** O formato que a conversa já declarou, quando a tela não está dizendo nenhum. */
  declaredFormat?: DesignFormat | null;
}

/**
 * A peça que a próxima geração desta conversa vai fazer, pelo que o servidor já sabe dela.
 *
 * Sem roteiro nem pausa, o formato vem da barra da tela (`formatHint`) e, faltando ela, do que a
 * conversa declarou em alguma mensagem. A barra volta para "Livre" a cada envio, então da segunda
 * mensagem em diante só a conversa sabe que o pedido era um post 4:5 — sem esta volta a janela
 * recomendava o modelo de deck logo depois de a pessoa ter pedido uma peça de um slide. A barra
 * vence porque é uma escolha que a pessoa acabou de fazer.
 */
export function pieceProfileOf(session: PieceSessionView | null | undefined, formatHint?: DesignFormat | null): PieceProfile {
  if (session?.pendingStyleProof) {
    return { format: session.pendingStyleProof.format, slides: session.pendingStyleProof.skeleton.length };
  }
  if (session?.pendingImageCandidates) {
    return { format: session.pendingImageCandidates.format, slides: session.pendingImageCandidates.enrichedSkeleton.length };
  }
  if (session?.pendingPlan) {
    return { format: session.pendingPlan.format, slides: session.pendingPlan.skeleton.length };
  }
  if (session?.pendingPhotoRule) return { format: session.pendingPhotoRule.format };
  return { format: formatHint ?? session?.declaredFormat ?? null };
}

/** A peça já começou num modelo e está parada numa pausa: a continuação não troca de modelo. */
export function isArtistChoiceLocked(session: PieceSessionView | null | undefined): boolean {
  return Boolean(session?.artistChoice && (session.pendingStyleProof || session.pendingImageCandidates));
}

export interface ArtistOptionView {
  choice: ArtistChoice;
  /** Nome do modelo para ler ("Gemini 4 Hydrogen"). A tela devolve `choice`, nunca isto. */
  label: string;
  /** O identificador do modelo, como está configurado. */
  model: string;
  /** O que é esta opção, em uma frase curta. */
  note: string;
}

export interface ArtistAdvice {
  recommended: ArtistChoice;
  reason: string;
  /** O que a janela abre marcado: a opção da peça, se ela já tem uma; senão a recomendada. */
  selected: ArtistChoice;
  locked: boolean;
  options: ArtistOptionView[];
}

/**
 * Monta o bloco "modelo da arte" da janela de ativação.
 *
 * Não traz valor em dinheiro por opção: a expectativa de gasto da janela vem do histórico de
 * gerações, que hoje é todo do modelo padrão, e a medição não sustenta um número para o outro
 * (metade num post, igual num deck de 3 slides). O que foi medido vai na frase do motivo.
 */
export function buildArtistAdvice(input: {
  session?: PieceSessionView | null;
  formatHint?: DesignFormat | null;
}): ArtistAdvice {
  const rec = recommendArtistModel(pieceProfileOf(input.session, input.formatHint));
  const locked = isArtistChoiceLocked(input.session);
  const selected = input.session?.artistChoice ?? rec.choice;

  const options = ARTIST_CHOICES.map((choice): ArtistOptionView => {
    const model = artistModelFor(choice);
    return { choice, label: prettyModelName(model), model, note: NOTES[choice] };
  });

  return { recommended: rec.choice, reason: rec.reason, selected, locked, options };
}
