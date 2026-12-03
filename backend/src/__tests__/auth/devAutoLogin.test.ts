import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { prismaMock } from '../helpers/client';
import { app } from '../../app';
import { config } from '../../config';
import { getDevAutoLoginEmail, isLoopbackAddress } from '../../auth/devAutoLogin';

const DEV_USER = {
  id: 'dev-root-1',
  email: 'brtzolkin@gmail.com',
  name: 'Root Dev',
  role: 'ADMIN',
};

describe('POST /api/auth/dev-login', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.user.findUnique = vi.fn().mockResolvedValue(DEV_USER);
    prismaMock.user.upsert = vi.fn();
    prismaMock.user.update = vi.fn();
    prismaMock.brandMember.createMany = vi.fn();
    prismaMock.brandMember.updateMany = vi.fn();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  function expectNoWrites() {
    expect(prismaMock.user.upsert).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(prismaMock.brandMember.createMany).not.toHaveBeenCalled();
    expect(prismaMock.brandMember.updateMany).not.toHaveBeenCalled();
  }

  it('retorna 404 fora de development mesmo com DEV_AUTO_LOGIN_EMAIL definido', async () => {
    process.env.NODE_ENV = 'production';
    process.env.DEV_AUTO_LOGIN_EMAIL = 'brtzolkin@gmail.com';

    expect(getDevAutoLoginEmail()).toBeNull();

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(404);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it('retorna 404 em development quando DEV_AUTO_LOGIN_EMAIL e root=dev estão ausentes', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.DEV_AUTO_LOGIN_EMAIL;
    delete process.env.root;
    delete process.env.ROOT;

    expect(getDevAutoLoginEmail()).toBeNull();

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(404);
    expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
  });

  it('com root=dev em development, loga a conta existente sem gravar nada no banco', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.DEV_AUTO_LOGIN_EMAIL;
    process.env.root = 'dev';

    expect(getDevAutoLoginEmail()).toBe('brtzolkin@gmail.com');

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual(DEV_USER);
    expect(prismaMock.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: 'brtzolkin@gmail.com' } }),
    );
    const payload = jwt.verify(res.body.data.token, config.jwtSecret) as { userId: string; role: string };
    expect(payload).toMatchObject({ userId: 'dev-root-1', role: 'ADMIN' });
    expectNoWrites();
  });

  it('aceita ROOT=dev maiúsculo em development e ignora fora de development', async () => {
    process.env.NODE_ENV = 'development';
    delete process.env.DEV_AUTO_LOGIN_EMAIL;
    delete process.env.root;
    process.env.ROOT = 'DEV';

    expect(getDevAutoLoginEmail()).toBe('brtzolkin@gmail.com');

    process.env.NODE_ENV = 'production';
    expect(getDevAutoLoginEmail()).toBeNull();

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(404);
  });

  it('normaliza DEV_AUTO_LOGIN_EMAIL e devolve o papel que a conta já tem', async () => {
    process.env.NODE_ENV = 'development';
    process.env.DEV_AUTO_LOGIN_EMAIL = '  Fulana@Exemplo.com ';
    const editor = { id: 'u-2', email: 'fulana@exemplo.com', name: 'Fulana', role: 'DESIGNER' };
    prismaMock.user.findUnique = vi.fn().mockResolvedValue(editor);

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(200);
    expect(res.body.data.user).toEqual(editor);
    const payload = jwt.verify(res.body.data.token, config.jwtSecret) as { role: string };
    expect(payload.role).toBe('DESIGNER');
    expectNoWrites();
  });

  it('retorna 404 quando a conta do e-mail não existe, sem criar usuário', async () => {
    process.env.NODE_ENV = 'development';
    process.env.DEV_AUTO_LOGIN_EMAIL = 'ninguem@exemplo.com';
    prismaMock.user.findUnique = vi.fn().mockResolvedValue(null);

    const res = await request(app).post('/api/auth/dev-login').send({});
    expect(res.status).toBe(404);
    expectNoWrites();
  });

  it('ignora X-Forwarded-For: a trava olha o socket, não o cabeçalho', async () => {
    process.env.NODE_ENV = 'development';
    process.env.root = 'dev';

    const res = await request(app).post('/api/auth/dev-login').set('X-Forwarded-For', '203.0.113.9').send({});
    // O teste roda no loopback, então continua 200 — o cabeçalho não muda o resultado.
    expect(res.status).toBe(200);
  });
});

describe('isLoopbackAddress', () => {
  it('aceita só endereços da própria máquina', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.0.10')).toBe(false);
    expect(isLoopbackAddress('::ffff:192.168.0.10')).toBe(false);
    expect(isLoopbackAddress('10.0.0.5')).toBe(false);
    expect(isLoopbackAddress(undefined)).toBe(false);
  });
});
