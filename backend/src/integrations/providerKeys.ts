import prisma from '../infra/prisma.js';
import { logger } from '../infra/logger.js';
import { encryptToken, decryptToken } from '../infra/tokenCrypto.js';
import { createError } from '../middleware/errorHandler.js';

// Chaves PRÓPRIAS de cada designer para serviços de geração (voz, efeitos, imagem e vídeo).
//
// Decisão do Gustavo (02/12/2026): a chave é do designer que usa o editor, não da empresa. Cada
// pessoa cadastra a sua em Integrações e o gasto cai na conta dela no fornecedor. Por isso:
//   - a chave é por USUÁRIO, nunca por projeto nem global, e não existe variável de ambiente
//     que sirva de reserva: sem chave cadastrada, a função simplesmente não está disponível;
//   - a chave fica cifrada (AES-256-GCM, a mesma dos tokens do Canva) e NUNCA volta para a tela
//     nem entra em log: o que se mostra é só o final dela, para a pessoa reconhecer qual é;
//   - quem age em nome do usuário (o editor ou um agente pelo conector) usa a chave DELE.

export const PROVIDERS = {
  elevenlabs: {
    label: 'ElevenLabs',
    purpose: 'Narração e efeitos sonoros para as peças em movimento.',
  },
  higgsfield: {
    label: 'Higgsfield',
    purpose: 'Geração de imagem e vídeo, só nos projetos que permitem material gerado.',
  },
} as const;

export type ProviderId = keyof typeof PROVIDERS;

export function isProviderId(value: string): value is ProviderId {
  return Object.prototype.hasOwnProperty.call(PROVIDERS, value);
}

export interface ProviderKeyStatus {
  provider: ProviderId;
  label: string;
  purpose: string;
  connected: boolean;
  /** Final da chave ("…a1b2"), para a pessoa reconhecer qual cadastrou. Nunca a chave. */
  hint: string | null;
  /** `true` quando o fornecedor confirmou a chave; `false` quando só o formato foi conferido. */
  verified: boolean;
  updatedAt: string | null;
}

const MIN_KEY = 16;
const MAX_KEY = 512;
const CHECK_TIMEOUT_MS = 8_000;

/** Tira espaço e quebra de linha de quem colou a chave; recusa o que não tem cara de chave. */
export function normalizeKey(provider: ProviderId, raw: unknown): string {
  if (typeof raw !== 'string') throw createError(400, 'Informe a chave.');
  const key = raw.trim();
  if (key.length < MIN_KEY || key.length > MAX_KEY || /\s/.test(key)) {
    throw createError(400, 'A chave parece incompleta. Copie de novo no painel do fornecedor, sem espaços.');
  }
  // A Higgsfield usa um par "id:segredo" no cabeçalho de autorização.
  if (provider === 'higgsfield' && !/^[^:\s]+:[^:\s]+$/.test(key)) {
    throw createError(400, 'A chave da Higgsfield tem duas partes, no formato id:segredo.');
  }
  return key;
}

export function keyHint(key: string): string {
  return `…${key.slice(-4)}`;
}

export type KeyCheck = 'ok' | 'rejected' | 'unknown';

/**
 * Pergunta ao fornecedor se a chave vale. Só a ElevenLabs é conferida de verdade (rota de leitura
 * da própria conta, que não gasta nada). Para a Higgsfield não há uma rota de conferência que eu
 * tenha confirmado na documentação, então o resultado é "unknown": a chave é guardada e a tela
 * avisa que ela só será testada no primeiro uso.
 */
export async function checkKey(provider: ProviderId, key: string, fetchImpl: typeof fetch = fetch): Promise<KeyCheck> {
  if (provider !== 'elevenlabs') return 'unknown';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const res = await fetchImpl('https://api.elevenlabs.io/v1/user', {
      headers: { 'xi-api-key': key },
      signal: controller.signal,
    });
    if (res.status === 401 || res.status === 403) return 'rejected';
    return res.ok ? 'ok' : 'unknown';
  } catch (err) {
    // Sem rede ou fornecedor fora do ar: não dá para afirmar nada sobre a chave.
    logger.warn('Não foi possível conferir a chave no fornecedor', {
      provider,
      error: err instanceof Error ? err.name : 'erro',
    });
    return 'unknown';
  } finally {
    clearTimeout(timer);
  }
}

export async function listProviderKeys(userId: string): Promise<ProviderKeyStatus[]> {
  const rows = await prisma.userProviderKey.findMany({
    where: { userId },
    select: { provider: true, keyHint: true, verified: true, updatedAt: true },
  });
  const byProvider = new Map(rows.map((r) => [r.provider, r]));
  return (Object.keys(PROVIDERS) as ProviderId[]).map((provider) => {
    const row = byProvider.get(provider);
    return {
      provider,
      label: PROVIDERS[provider].label,
      purpose: PROVIDERS[provider].purpose,
      connected: Boolean(row),
      hint: row?.keyHint ?? null,
      verified: row?.verified ?? false,
      updatedAt: row?.updatedAt ? row.updatedAt.toISOString() : null,
    };
  });
}

export async function saveProviderKey(
  userId: string,
  provider: ProviderId,
  rawKey: unknown,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderKeyStatus> {
  const key = normalizeKey(provider, rawKey);
  const check = await checkKey(provider, key, fetchImpl);
  if (check === 'rejected') {
    throw createError(400, `A ${PROVIDERS[provider].label} recusou esta chave. Confira se ela está ativa e copie de novo.`);
  }
  const data = { encryptedKey: encryptToken(key), keyHint: keyHint(key), verified: check === 'ok' };
  const row = await prisma.userProviderKey.upsert({
    where: { userId_provider: { userId, provider } },
    create: { userId, provider, ...data },
    update: data,
    select: { keyHint: true, verified: true, updatedAt: true },
  });
  logger.info('Chave própria cadastrada', { provider, verified: row.verified }); // nunca a chave nem o final dela
  return {
    provider,
    label: PROVIDERS[provider].label,
    purpose: PROVIDERS[provider].purpose,
    connected: true,
    hint: row.keyHint,
    verified: row.verified,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function removeProviderKey(userId: string, provider: ProviderId): Promise<void> {
  await prisma.userProviderKey.deleteMany({ where: { userId, provider } });
}

/**
 * A chave em claro, para chamar o fornecedor EM NOME deste usuário. `null` = não cadastrou: quem
 * chama deve dizer à pessoa para cadastrar em Integrações, e nunca usar a chave de outro usuário.
 */
export async function getProviderKey(userId: string, provider: ProviderId): Promise<string | null> {
  const row = await prisma.userProviderKey.findUnique({
    where: { userId_provider: { userId, provider } },
    select: { encryptedKey: true },
  });
  if (!row) return null;
  try {
    return decryptToken(row.encryptedKey);
  } catch {
    // Segredo de cifra trocado no servidor: a chave guardada não abre mais. Trata como ausente.
    logger.warn('Chave própria guardada não pôde ser aberta; trate como não cadastrada', { provider });
    return null;
  }
}
