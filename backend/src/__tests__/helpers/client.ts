import { prisma } from '../../infra/prisma';
import { beforeEach, vi } from 'vitest';

// Sem isto, os testes falam com o Redis REAL do .env: o rate limiter de verdade
// contava as requisições dos testes e, depois de algumas rodadas, começava a
// devolver 429 — teste dependendo de (e sujando) infraestrutura de produção.
// Contador em memória, zerado a cada processo de teste.
vi.mock('../../infra/redis', () => {
  const contadores = new Map<string, number>();
  return {
    redis: {
      incr: vi.fn(async (key: string) => {
        const n = (contadores.get(key) ?? 0) + 1;
        contadores.set(key, n);
        return n;
      }),
      expire: vi.fn(async () => 1),
      // Faltava: middleware/rateLimit.ts chama `redis.ttl(key)` quando o contador
      // ULTRAPASSA o teto, para montar o header Retry-After. Sem este método no mock, a
      // chamada lançava `TypeError: redis.ttl is not a function` — capturado pelo
      // `catch` fail-open do próprio rateLimit (silenciosamente deixava a requisição
      // passar). Bug latente: nenhum teste, antes deste round, tinha derrubado um rate
      // limiter até o teto de verdade dentro de uma única rodada de testes — por isso
      // nunca tinha sido notado. Valor fixo (60s) é suficiente: os testes conferem que
      // o header existe, não o segundo exato.
      ttl: vi.fn(async () => 60),
      get: vi.fn(async () => null),
      set: vi.fn(async () => 'OK'),
      del: vi.fn(async () => 1),
      quit: vi.fn(async () => 'OK'),
      incrby: vi.fn(async () => 1),
      rpush: vi.fn(async () => 1),
      lrange: vi.fn(async () => []),
      ltrim: vi.fn(async () => 'OK'),
      // Contabilidade por modelo lê índices (SET) e hashes; sem registro, tudo vazio.
      smembers: vi.fn(async () => []),
      hgetall: vi.fn(async () => ({})),
      // Contadores/hashes do teto de IA usam multi(): o mock encadeia e não fala com Redis.
      multi: vi.fn(() => {
        const chain = {
          incrby: vi.fn(() => chain),
          hincrby: vi.fn(() => chain),
          sadd: vi.fn(() => chain),
          expire: vi.fn(() => chain),
          hgetall: vi.fn(() => chain),
          exec: vi.fn(async () => []),
        };
        return chain;
      }),
    },
  };
});

vi.mock('../../studio/sessionStore', () => ({
  createSession: vi.fn(),
  getSession: vi.fn(async () => null),
  getSessionMeta: vi.fn(async () => null),
  updateSession: vi.fn(),
  appendMessage: vi.fn(),
  getRecentSession: vi.fn(async () => null),
}));

vi.mock('../../brand/memoryStore', () => ({
  getBrandMemory: vi.fn(async () => ({})),
  updateBrandMemory: vi.fn(),
  getUserMemory: vi.fn(async () => ({})),
  updateUserMemory: vi.fn(),
  touchRecentBrand: vi.fn(),
}));

vi.mock('../../infra/prisma', () => {
  const prismaMock: Record<string, unknown> = {
    brand: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    brandProfile: { findUnique: vi.fn(), upsert: vi.fn() },
    invite: { create: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    brandMember: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    user: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    notification: { create: vi.fn() },
    userProviderKey: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
    asset: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    folder: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    brandConfig: { findUnique: vi.fn(), upsert: vi.fn(), update: vi.fn() },
    post: { findFirst: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    postVersion: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
    slide: { findMany: vi.fn(), findFirst: vi.fn(), update: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
    reference: { findFirst: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  };

  // O aceite de convite roda numa transação. Executamos o callback com o próprio mock,
  // então as asserções sobre user.create/brandMember.create seguem valendo dentro dela.
  // Consultas cruas (lista leve da Galeria): cada teste define o retorno.
  prismaMock.$queryRaw = vi.fn();

  prismaMock.$transaction = vi.fn((fn: (tx: unknown) => unknown) =>
    typeof fn === 'function' ? fn(prismaMock) : Promise.resolve(fn),
  );

  return {
    __esModule: true,
    prisma: prismaMock,
    default: prismaMock,
  };
});

export const prismaMock = prisma as unknown as Record<string, Record<string, ReturnType<typeof vi.fn>>>;

beforeEach(() => {
  vi.clearAllMocks();
});
