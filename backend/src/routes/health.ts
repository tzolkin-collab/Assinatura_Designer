import { Router } from 'express';
import { prisma } from '../infra/prisma.js';
import { redis } from '../infra/redis.js';

export const healthRouter = Router();

const READY_CHECK_TIMEOUT_MS = 3_000;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function checkPostgres(): Promise<'ok' | 'error'> {
  try {
    await withTimeout(prisma.$queryRaw`SELECT 1`, READY_CHECK_TIMEOUT_MS);
    return 'ok';
  } catch {
    return 'error';
  }
}

async function checkRedis(): Promise<'ok' | 'error'> {
  try {
    const pong = await withTimeout(redis.ping(), READY_CHECK_TIMEOUT_MS);
    return pong === 'PONG' ? 'ok' : 'error';
  } catch {
    return 'error';
  }
}

healthRouter.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

healthRouter.get('/ready', async (_req, res) => {
  const [postgres, redisStatus] = await Promise.all([checkPostgres(), checkRedis()]);
  const ready = postgres === 'ok' && redisStatus === 'ok';

  res.status(ready ? 200 : 503).json({
    status: ready ? 'ok' : 'degraded',
    checks: {
      postgres,
      redis: redisStatus,
    },
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});
