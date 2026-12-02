import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prismaMock } from '../helpers/client';
import { app } from '../../app';
import { config } from '../../config';
import { getDevAutoLoginEmail } from '../../auth/devAutoLogin';

describe('POST /api/auth/dev-login', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.upsert = vi.fn().mockResolvedValue({
      id: 'dev-root-1',
      email: 'brtzolkin@gmail.com',
      name: 'Root Dev',
      role: 'ADMIN',
    });
    prismaMock.brand.findMany = vi.fn().mockResolvedValue([{ id: 'brand-1' }, { id: 'brand-2' }]);
    prismaMock.brandMember.createMany = vi.fn().mockResolvedValue({ count: 2 });
    prismaMock.brandMember.updateMany = vi.fn().mockResolvedValue({ count: 1 });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('retorna 404 fora de development mesmo com DEV_AUTO_LOGIN_EMAIL definido', async () => {
    process.env.NODE_ENV = 'production';
    process.env.DEV_AUTO_LOGIN_EMAIL = 'brtzolkin@gmail.com';

    expect(getDevAutoLoginEmail()).toBeNull();

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(404);
    expect(prismaMock.user.upsert).not.toHaveBeenCalled();
  });

  it('retorna 404 em development quando DEV_AUTO_LOGIN_EMAIL e root=dev estão ausentes', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.DEV_AUTO_LOGIN_EMAIL;
    delete process.env.root;
    delete process.env.ROOT;

    expect(getDevAutoLoginEmail()).toBeNull();

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(404);
    expect(prismaMock.user.upsert).not.toHaveBeenCalled();
  });

  it('ativa auto-login como brtzolkin@gmail.com quando root=dev em development', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.DEV_AUTO_LOGIN_EMAIL;
    process.env.root = 'dev';

    expect(getDevAutoLoginEmail()).toBe('brtzolkin@gmail.com');

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual({
      id: 'dev-root-1',
      email: 'brtzolkin@gmail.com',
      name: 'Root Dev',
      role: 'ADMIN',
    });
    expect(prismaMock.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: 'brtzolkin@gmail.com' },
        update: { role: 'ADMIN' },
      }),
    );
  });

  it('aceita ROOT=dev maiúsculo em development e ignora root=dev fora de development', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.DEV_AUTO_LOGIN_EMAIL;
    delete process.env.root;
    process.env.ROOT = 'DEV';

    expect(getDevAutoLoginEmail()).toBe('brtzolkin@gmail.com');

    process.env.NODE_ENV = 'production';
    expect(getDevAutoLoginEmail()).toBeNull();

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(404);
    expect(prismaMock.user.upsert).not.toHaveBeenCalled();
  });

  it('loga como ADMIN global e garante OWNER em todas as marcas em development', async () => {
    process.env.NODE_ENV = 'development';
    process.env.DEV_AUTO_LOGIN_EMAIL = '  BrTzolkin@gmail.com ';

    expect(getDevAutoLoginEmail()).toBe('brtzolkin@gmail.com');

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual({
      id: 'dev-root-1',
      email: 'brtzolkin@gmail.com',
      name: 'Root Dev',
      role: 'ADMIN',
    });

    const payload = jwt.verify(res.body.data.token, config.jwtSecret) as { userId: string; role: string };
    expect(payload).toMatchObject({ userId: 'dev-root-1', role: 'ADMIN' });

    expect(prismaMock.user.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: 'brtzolkin@gmail.com' },
        update: { role: 'ADMIN' },
      }),
    );
    expect(prismaMock.brandMember.createMany).toHaveBeenCalledWith({
      data: [
        { userId: 'dev-root-1', brandId: 'brand-1', role: 'OWNER' },
        { userId: 'dev-root-1', brandId: 'brand-2', role: 'OWNER' },
      ],
      skipDuplicates: true,
    });
    expect(prismaMock.brandMember.updateMany).toHaveBeenCalledWith({
      where: { userId: 'dev-root-1', role: { not: 'OWNER' } },
      data: { role: 'OWNER' },
    });
  });
});
