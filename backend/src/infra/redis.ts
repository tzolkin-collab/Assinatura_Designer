import Redis from 'ioredis';
import { config } from '../config.js';
import { logger } from './logger.js';

export const redis = new Redis(config.redisUrl, {
  lazyConnect: true,
  maxRetriesPerRequest: 5,
  connectTimeout: 10000,
  // TCP keepalive — previne ECONNRESET por idle em hosts gerenciados
  keepAlive: 10000,
  // Backoff exponencial sem teto de tentativas: quedas breves do Redis gerenciado
  // não podem matar a reconexão permanentemente após 20 tentativas.
  retryStrategy: (times) => Math.min(times * 200, 5000),
  // Re-conecta automaticamente em erros de rede transitórios
  reconnectOnError: (err) => {
    const resetErrors = ['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED'];
    return resetErrors.some((code) => err.message.includes(code));
  },
});

redis.on('error', (err) => logger.error('Redis com erro', { error: err.message }));
redis.on('reconnecting', () => logger.warn('Redis reconectando'));
redis.on('connect', () => logger.info('Redis conectado'));

// ── TTLs ──────────────────────────────────────────────────────────────────────
export const SESSION_TTL = 60 * 60 * 24; // 24h
export const RECENT_TTL = 60 * 60 * 2;   // 2h  (hot cache para reabertura rápida)

// ── Keys ──────────────────────────────────────────────────────────────────────
//
// Agora a sessão são três keys, e cada escrita toca só o que mudou:
//   :meta     HASH   — campos escalares (fase, status, pergunta ativa...). Bytes.
//   :messages LIST   — RPUSH por mensagem: O(1) e não reescreve o histórico.
//   :design   STRING — o design, gravado só quando o design muda.
//
// O sufixo v2 é de propósito: as sessões antigas (JSON string na key antiga) têm tipo
// incompatível com HASH e dariam WRONGTYPE. Assim elas simplesmente expiram sozinhas.
export const sessionMetaKey = (id: string) => `fabrica:session:v2:${id}:meta`;
export const sessionMsgsKey = (id: string) => `fabrica:session:v2:${id}:messages`;
export const sessionDesignKey = (id: string) => `fabrica:session:v2:${id}:design`;
// Orientações em tempo real (studio/advice.ts) e pedido de interrupção cooperativa
// (studio/interrupt.ts). Ficam em keys PRÓPRIAS, fora do blob da sessão.
export const sessionAdviceKey = (id: string) => `fabrica:session:v2:${id}:advice`;
export const sessionInterruptKey = (id: string) => `fabrica:session:v2:${id}:interrupt`;
export const memBrandKey = (slug: string) => `fabrica:memory:brand:${slug}`;
export const memUserKey = (uid: string) => `fabrica:memory:user:${uid}`;
/** Marcador de "esteve ativa" — não é mais uma CÓPIA da sessão, só uma bandeira. */
export const recentKey = (id: string) => `fabrica:recent:v2:${id}`;
