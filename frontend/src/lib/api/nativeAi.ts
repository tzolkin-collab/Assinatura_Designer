// Ativação da IA nativa (a IA que o próprio Designer chama por API e paga).
//
// Regra do produto: ela nunca roda sozinha. A pessoa ativa depois de ver a expectativa de gasto.
// O servidor recusa qualquer chamada sem ativação (código NATIVE_AI_NOT_ACTIVATED); este módulo é
// a ponte entre quem dispara a ação e a janela que pergunta. A janela é o componente NativeAiGate,
// montado uma vez no AppShell.
//
// Duas medidas de pergunta:
//  - Na conversa da Fábrica (mensagem, resposta em cartão, "Pausar e enviar", recusa da peça), a
//    janela abre UMA VEZ POR CONVERSA (decisão do Gustavo, 03/12/2026): confirmNativeAiForConversation,
//    com o registro em nativeAiConversation.ts. Ali ela mostra também o modelo da arte, com o
//    recomendado para a peça marcado.
//  - Nas outras ações (edição de slide, leitura de brandbook, fotos), a cada uso: confirmNativeAi.

export const NATIVE_AI_NOT_ACTIVATED = 'NATIVE_AI_NOT_ACTIVATED';
export const NATIVE_AI_HEADER = 'X-Native-Ai';

export type NativeAiFeature = 'chat' | 'pipeline' | 'edit-slide' | 'brand-import' | 'other';

export interface NativeAiEstimate {
  feature: NativeAiFeature;
  label: string;
  estimated: true;
  usd: number;
  brl: number | null;
  basis: 'historico' | 'referencia';
  sample: number;
}

/** Opção de modelo da arte. A tela manda a opção, nunca o nome do modelo. */
export type ArtistChoice = 'padrao' | 'alternativo';

export interface ArtistOption {
  choice: ArtistChoice;
  /** Nome do modelo para ler ("Gemini 4 Hydrogen"). */
  label: string;
  /** Identificador do modelo, como o servidor o configura. */
  model: string;
  /** O que é esta opção, em uma frase curta. */
  note: string;
}

export interface ArtistAdvice {
  recommended: ArtistChoice;
  reason: string;
  /** O que a janela abre marcado: a opção que a peça já tem, ou a recomendada. */
  selected: ArtistChoice;
  /** A peça já começou num modelo e está numa pausa: a continuação não troca. */
  locked: boolean;
  options: ArtistOption[];
}

/** O que a tela sabe da peça na hora de perguntar. Serve só para o servidor recomendar o modelo. */
export interface NativeAiPiece {
  sessionId?: string | null;
  /** Formato escolhido na barra de formatos, no vocabulário do servidor ('single', 'presentation'...). */
  format?: string | null;
}

export interface NativeAiAnswer {
  ok: boolean;
  /** A opção de modelo que estava marcada quando a pessoa ativou. Ausente se a janela não mostrou opções. */
  artistChoice?: ArtistChoice;
}

/** 'acao' = vale só para esta ação. 'conversa' = vale para a conversa inteira. Muda o texto da janela. */
export type NativeAiScope = 'acao' | 'conversa';

type Ask = (features: NativeAiFeature[], piece?: NativeAiPiece, scope?: NativeAiScope) => Promise<NativeAiAnswer>;

let ask: Ask | null = null;

/** Chamado pelo NativeAiGate ao montar. Devolve a função de limpeza. */
export function registerNativeAiAsk(fn: Ask): () => void {
  ask = fn;
  return () => {
    if (ask === fn) ask = null;
  };
}

/**
 * Pergunta à pessoa se ativa a IA nativa para esta ação, mostrando a expectativa de gasto.
 * Sem janela montada (tela pública, teste), a resposta é NÃO: na dúvida, não gasta.
 */
export function confirmNativeAi(features: NativeAiFeature[]): Promise<boolean> {
  return ask ? ask(features).then((a) => a.ok) : Promise.resolve(false);
}

/**
 * A pergunta das ações da conversa: o "sim" vale para a conversa inteira, e a janela diz isso. Com
 * a peça, ela mostra também o modelo da arte, com o recomendado marcado, e devolve a opção escolhida.
 * Quem chama guarda a ativação (ensureConversationAi, em nativeAiConversation.ts).
 */
export function confirmNativeAiForConversation(features: NativeAiFeature[], piece?: NativeAiPiece): Promise<NativeAiAnswer> {
  return ask ? ask(features, piece, 'conversa') : Promise.resolve({ ok: false });
}

/** Query da estimativa. A conversa e o formato só entram quando existem. */
export function nativeAiEstimateQuery(features: NativeAiFeature[], piece?: NativeAiPiece): string {
  const query = new URLSearchParams({ features: features.join(',') });
  if (piece?.sessionId) query.set('sessionId', piece.sessionId);
  if (piece?.format) query.set('format', piece.format);
  return query.toString();
}

/** Que tipo de uso é, pelo endereço da chamada. Serve só para escolher a estimativa mostrada. */
export function nativeAiFeatureOf(endpoint: string): NativeAiFeature {
  const path = endpoint.split('?')[0];
  if (/\/posts\/[^/]+\/(slides|edit|ai)/.test(path) || /edit-slide|\/slides\/\d+/.test(path)) return 'edit-slide';
  if (/brandbook|profile\/import|extract-from-logo|generate-briefing|ingest/.test(path)) return 'brand-import';
  if (/\/fabrica\//.test(path)) return 'chat';
  return 'other';
}

/** "R$ 2,30" quando o servidor tem câmbio; senão "US$ 0,40". Menos de um centavo vira "menos de". */
export function formatNativeAiCost(e: { usd: number; brl: number | null }): string {
  const emReais = e.brl !== null && e.brl !== undefined;
  const valor = emReais ? (e.brl as number) : e.usd;
  const simbolo = emReais ? 'R$' : 'US$';
  if (valor > 0 && valor < 0.01) return `menos de ${simbolo} 0,01`;
  return `${simbolo} ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** O campo que vai junto da mensagem. Só existe quando a janela mostrou as opções de modelo. */
export function artistChoiceOf(answer: NativeAiAnswer): { artistChoice?: ArtistChoice } {
  return answer.artistChoice ? { artistChoice: answer.artistChoice } : {};
}
