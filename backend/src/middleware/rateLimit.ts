import type { Request, Response, NextFunction } from 'express';
import { redis } from '../infra/redis.js';
import { createError } from './errorHandler.js';
import type { AuthRequest } from './auth.js';

// Rate limiter de janela fixa, apoiado no Redis (funciona entre processos, ao
// contrário de um contador em memória). Usado para frear brute-force em
// login/registro. Fail-open: se o Redis estiver fora, NÃO bloqueia requisições
// legítimas — segurança não deve derrubar o login por indisponibilidade da fila.
export interface RateLimitPolicy {
  windowSec: number;
  max: number;
  keyPrefix: string;
}

const RATE_LIMIT_LUA = `
local c = redis.call('INCR', KEYS[1])
if c == 1 or redis.call('TTL', KEYS[1]) == -1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
local t = redis.call('TTL', KEYS[1])
return {c, t}
`;

/**
 * Consome UMA unidade do balde `ratelimit:<prefixo>:<identidade>` e diz se ainda cabe. É o miolo do middleware
 * abaixo, exposto para quem não passa por rota HTTP (ferramentas MCP) dividir o MESMO balde — o orçamento de
 * sanitização de SVG é do processo inteiro, e uma conta não pode furá-lo entrando por outra porta.
 * Fail-open, como o middleware: Redis fora não bloqueia ninguém.
 */
export async function consumeRateLimit(
  policy: RateLimitPolicy,
  identity: string,
): Promise<{ allowed: boolean; retryAfterSec: number }> {
  try {
    const key = `ratelimit:${policy.keyPrefix}:${identity}`;
    const redisWithEval = redis as unknown as {
      eval?: (script: string, numkeys: number, ...args: (string | number)[]) => Promise<unknown>;
    };

    if (typeof redisWithEval.eval === 'function') {
      const res = await redisWithEval.eval(RATE_LIMIT_LUA, 1, key, policy.windowSec);
      if (Array.isArray(res) && res.length >= 2) {
        const count = Number(res[0]) || 0;
        const ttl = Number(res[1]) || 0;
        if (count > policy.max) {
          return { allowed: false, retryAfterSec: ttl > 0 ? ttl : policy.windowSec };
        }
        return { allowed: true, retryAfterSec: 0 };
      }
    }

    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, policy.windowSec);
    }
    if (count > policy.max) {
      let ttl = await redis.ttl(key);
      // Cura chave órfã sem TTL caso INCR e EXPIRE tenham se separado numa queda.
      if (ttl === -1) {
        await redis.expire(key, policy.windowSec);
        ttl = policy.windowSec;
      }
      return { allowed: false, retryAfterSec: ttl > 0 ? ttl : policy.windowSec };
    }
    return { allowed: true, retryAfterSec: 0 };
  } catch {
    return { allowed: true, retryAfterSec: 0 };
  }
}

export function rateLimit(opts: { windowSec: number; max: number; keyPrefix: string; keyBy?: 'ip' | 'user' }) {
  const { windowSec, max, keyPrefix, keyBy = 'ip' } = opts;

  return async (req: Request, res: Response, next: NextFunction) => {
    const userId = keyBy === 'user' ? (req as AuthRequest).user?.userId : undefined;
    const identity = userId ?? `ip:${(req.ip || req.socket.remoteAddress || 'unknown').toString()}`;
    const result = await consumeRateLimit({ windowSec, max, keyPrefix }, identity);
    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      return next(createError(429, 'Muitas tentativas. Tente novamente em instantes.'));
    }
    next();
  };
}
