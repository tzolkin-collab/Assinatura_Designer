// Ativação da IA nativa (a IA que o próprio Designer chama por API e paga).
//
// Regra do produto: ela nunca roda sozinha. A cada uso a pessoa precisa ativar, depois de ver a
// expectativa de gasto. O servidor recusa qualquer chamada sem ativação (código
// NATIVE_AI_NOT_ACTIVATED); este módulo é a ponte entre quem dispara a ação e a janela que pergunta.
// A janela é o componente NativeAiGate, montado uma vez no AppShell.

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

type Ask = (features: NativeAiFeature[]) => Promise<boolean>;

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
  return ask ? ask(features) : Promise.resolve(false);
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
export function formatNativeAiCost(e: Pick<NativeAiEstimate, 'usd' | 'brl'>): string {
  const emReais = e.brl !== null && e.brl !== undefined;
  const valor = emReais ? (e.brl as number) : e.usd;
  const simbolo = emReais ? 'R$' : 'US$';
  if (valor > 0 && valor < 0.01) return `menos de ${simbolo} 0,01`;
  return `${simbolo} ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
