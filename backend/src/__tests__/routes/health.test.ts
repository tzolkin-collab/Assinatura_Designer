import { describe, it, expect, vi, beforeEach } from 'vitest';
import express from 'express';
import request from 'supertest';

const mockPrisma = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
}));

const mockRedis = vi.hoisted(() => ({
  ping: vi.fn(),
}));

vi.mock('../../infra/prisma.js', () => ({
  prisma: mockPrisma,
}));

vi.mock('../../infra/redis.js', () => ({
  redis: mockRedis,
}));

import { healthRouter } from '../../routes/health.js';

function createTestApp() {
  const app = express();
  app.use('/api/health', healthRouter);
  return app;
}

describe('healthRouter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('GET /api/health returns 200 ok', async () => {
    const res = await request(createTestApp()).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.uptime).toBe('number');
  });

  it('GET /api/health/ready returns 200 when postgres and redis are healthy', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    mockRedis.ping.mockResolvedValue('PONG');

    const res = await request(createTestApp()).get('/api/health/ready');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.checks).toEqual({ postgres: 'ok', redis: 'ok' });
  });

  it('GET /api/health/ready returns 503 when redis fails', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    mockRedis.ping.mockRejectedValue(new Error('ECONNREFUSED redis://user:secret@host:6379'));

    const res = await request(createTestApp()).get('/api/health/ready');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.checks).toEqual({ postgres: 'ok', redis: 'error' });
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });

  it('GET /api/health/ready returns 503 when postgres fails', async () => {
    mockPrisma.$queryRaw.mockRejectedValue(new Error('postgres://user:secret@host/db down'));
    mockRedis.ping.mockResolvedValue('PONG');

    const res = await request(createTestApp()).get('/api/health/ready');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('degraded');
    expect(res.body.checks).toEqual({ postgres: 'error', redis: 'ok' });
    expect(JSON.stringify(res.body)).not.toContain('secret');
  });
});
