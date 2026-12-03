import prisma from '../infra/prisma.js';
import { logger } from '../infra/logger.js';
import { config } from '../config.js';
import { createError } from '../middleware/errorHandler.js';
import { getAiContext } from './aiContext.js';
import { estimateRunCost, type CostStepInput } from './generationCost.js';

// Portão da IA nativa (decisão do Gustavo, 02/12/2026).
//
// "IA nativa" é a IA que o próprio Designer chama por API e paga: o chat da tela Criar, a geração
// da peça, a edição de slide por IA, a leitura de brandbook. O trabalho feito por um agente
// externo pelo conector (Claude, ChatGPT) NÃO passa por aqui: lá quem pensa e paga é o agente.
//
// Regra: a IA nativa nunca roda sozinha. Cada uso precisa ser ATIVADO pela pessoa, que antes vê
// quanto aquilo deve custar. A ativação viaja no contexto da operação (aiContext.nativeAi) e este
// portão fica no mesmo gargalo do teto de gasto (assertWithinBudget), por onde passa TODA chamada
// ao modelo. Sem ativação, a chamada é recusada antes de gastar um token.
//
// Como a ativação chega até aqui:
//   - HTTP: cabeçalho `X-Native-Ai: on`, que a tela só manda depois do "sim" da pessoa;
//   - chat (WebSocket): campo `nativeAi: true` na mensagem;
//   - geração em fila: a ativação da mensagem que pediu a peça viaja dentro do job.
//
// `NATIVE_AI_REQUIRE_ACTIVATION=off` desliga o portão (saída de emergência e suíte de testes).

export const NATIVE_AI_NOT_ACTIVATED = 'NATIVE_AI_NOT_ACTIVATED';
export const NATIVE_AI_HEADER = 'x-native-ai';

export const NATIVE_AI_MESSAGE =
  'Esta ação usa a IA do Designer, que tem custo. Confirme o uso para continuar.';

export function isNativeAiGateOn(): boolean {
  return process.env.NATIVE_AI_REQUIRE_ACTIVATION !== 'off';
}

/** O cabeçalho só vale com o valor exato: qualquer outra coisa conta como "não ativou". */
export function nativeAiFromHeader(value: unknown): boolean {
  return typeof value === 'string' && value.trim().toLowerCase() === 'on';
}

/**
 * A operação em curso pode usar a IA nativa? Para quem tem um caminho SEM IA (o enquadramento de foto
 * cai no centro): pergunta antes e nem chama o modelo, em vez de tomar a recusa.
 */
export function isNativeAiAllowed(): boolean {
  return !isNativeAiGateOn() || getAiContext().nativeAi === true;
}

/** Recusa a chamada ao modelo quando a operação em curso não foi ativada pela pessoa. */
export function assertNativeAiActivated(): void {
  if (!isNativeAiGateOn()) return;
  const ctx = getAiContext();
  if (ctx.nativeAi === true) return;
  logger.warn('IA nativa recusada: uso não ativado', { feature: ctx.feature ?? 'desconhecido' });
  throw createError(428, NATIVE_AI_MESSAGE, NATIVE_AI_NOT_ACTIVATED);
}

// ── Expectativa de gasto ──────────────────────────────────────────────────────────────────

export const NATIVE_AI_FEATURES = ['chat', 'pipeline', 'edit-slide', 'brand-import', 'other'] as const;
export type NativeAiFeature = (typeof NATIVE_AI_FEATURES)[number];

export function toNativeAiFeature(value: unknown): NativeAiFeature {
  return (NATIVE_AI_FEATURES as readonly string[]).includes(String(value)) ? (value as NativeAiFeature) : 'other';
}

const LABELS: Record<NativeAiFeature, string> = {
  chat: 'Conversa com o agente',
  pipeline: 'Geração da peça',
  'edit-slide': 'Edição de slide por IA',
  'brand-import': 'Leitura de brandbook ou manual',
  other: 'Outra ação com IA',
};

/**
 * Valores de referência em dólar, usados só enquanto não há histórico da própria instalação.
 * `pipeline` vem da medição de 11/10/2026 (cerca de US$ 0,40 por apresentação de 7 slides); os
 * demais são ordem de grandeza, e a tela diz que é referência e não média medida.
 */
const REFERENCE_USD: Record<NativeAiFeature, number> = {
  chat: 0.02,
  pipeline: 0.4,
  'edit-slide': 0.05,
  'brand-import': 0.1,
  other: 0.03,
};

const HISTORY_RUNS = 20;
const MIN_RUNS_FOR_HISTORY = 3;

export interface NativeAiEstimate {
  feature: NativeAiFeature;
  label: string;
  /** Sempre estimativa: nunca é fatura. */
  estimated: true;
  usd: number;
  /** Só quando o servidor tem câmbio configurado (AI_USD_TO_BRL). */
  brl: number | null;
  /** 'historico' = mediana das últimas execuções reais; 'referencia' = valor de tabela. */
  basis: 'historico' | 'referencia';
  sample: number;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function toBrl(usd: number): number | null {
  return config.aiUsdToBrl > 0 ? Math.round(usd * config.aiUsdToBrl * 100) / 100 : null;
}

function reference(feature: NativeAiFeature): NativeAiEstimate {
  const usd = REFERENCE_USD[feature];
  return { feature, label: LABELS[feature], estimated: true, usd, brl: toBrl(usd), basis: 'referencia', sample: 0 };
}

/**
 * Quanto uma ação deve custar: a mediana do que as últimas execuções do mesmo tipo custaram de
 * verdade. Com menos de três execuções registradas (ou se o histórico não puder ser lido), cai no
 * valor de referência. Nunca lança: a estimativa não pode impedir a pessoa de decidir.
 */
export async function estimateNativeAi(feature: NativeAiFeature): Promise<NativeAiEstimate> {
  if (feature === 'other' || feature === 'brand-import') return reference(feature);
  try {
    const runs = await prisma.generationRun.findMany({
      where: { feature, status: 'COMPLETED' },
      orderBy: { startedAt: 'desc' },
      take: HISTORY_RUNS,
      select: {
        startedAt: true,
        finishedAt: true,
        steps: { select: { kind: true, role: true, model: true, inputTokens: true, outputTokens: true, error: true, metadata: true } },
      },
    });
    const costs = runs
      .map((r) => estimateRunCost(r, r.steps as CostStepInput[]).totalUsd)
      .filter((v) => Number.isFinite(v) && v > 0);
    if (costs.length < MIN_RUNS_FOR_HISTORY) return reference(feature);
    const usd = Math.round(median(costs) * 10000) / 10000;
    return { feature, label: LABELS[feature], estimated: true, usd, brl: toBrl(usd), basis: 'historico', sample: costs.length };
  } catch (err) {
    logger.warn('Histórico de custo indisponível: estimativa cai no valor de referência', {
      feature,
      error: err instanceof Error ? err.message : String(err),
    });
    return reference(feature);
  }
}

export async function estimateNativeAiMany(features: NativeAiFeature[]): Promise<NativeAiEstimate[]> {
  const unique = [...new Set(features)];
  return Promise.all(unique.map((f) => estimateNativeAi(f)));
}
