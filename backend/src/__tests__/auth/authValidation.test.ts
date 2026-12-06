import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import request from 'supertest';
import { prismaMock } from '../helpers/client';
import { app } from '../../app';

// Valida os schemas zod de routes/auth.ts. Os casos 400 curto-circuitam no
// parseBody, antes de qualquer acesso ao banco; os casos "shape válido" provam que
// a validação passou ao cair no comportamento downstream (409 email em uso, 401
// credencial inválida).

describe('auth — validação de corpo (zod)', () => {
  beforeEach(() => {
    prismaMock.user.findUnique = vi.fn();
  });

  describe('POST /api/auth/register', () => {
    it('400 com email inválido', async () => {
      const res = await request(app).post('/api/auth/register').send({ email: 'nao-e-email', password: 'senha-forte-1', name: 'Ana' });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('Email inválido');
    });

    it('400 com senha curta', async () => {
      const res = await request(app).post('/api/auth/register').send({ email: 'a@b.com', password: '123', name: 'Ana' });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain('senha');
    });

    it('400 sem nome', async () => {
      const res = await request(app).post('/api/auth/register').send({ email: 'a@b.com', password: 'senha-forte-1' });
      expect(res.status).toBe(400);
    });

    it('shape válido passa da validação (email já em uso → 409)', async () => {
      prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'a@b.com' });
      const res = await request(app).post('/api/auth/register').send({ email: 'a@b.com', password: 'senha-forte-1', name: 'Ana' });
      expect(res.status).toBe(409);
    });
  });

  describe('POST /api/auth/register — fechado fora de dev/teste', () => {
    const original = { NODE_ENV: process.env.NODE_ENV, ALLOW: process.env.ALLOW_OPEN_REGISTRATION };
    afterEach(() => {
      process.env.NODE_ENV = original.NODE_ENV;
      if (original.ALLOW === undefined) delete process.env.ALLOW_OPEN_REGISTRATION;
      else process.env.ALLOW_OPEN_REGISTRATION = original.ALLOW;
    });

    const body = { email: 'novo@exemplo.com', password: 'senha-forte-1', name: 'Ana' };
    // Cada caso usa um IP próprio: o /register tem rate limit de 5/h por IP e os testes acima já gastam 4.

    it('403 em produção, sem tocar no banco', async () => {
      process.env.NODE_ENV = 'production';
      delete process.env.ALLOW_OPEN_REGISTRATION;
      prismaMock.user.create = vi.fn();
      const res = await request(app).post('/api/auth/register').set('X-Forwarded-For', '198.51.100.1').send(body);
      expect(res.status).toBe(403);
      expect(prismaMock.user.findUnique).not.toHaveBeenCalled();
      expect(prismaMock.user.create).not.toHaveBeenCalled();
    });

    it('403 com NODE_ENV ausente (fechado por omissão)', async () => {
      delete process.env.NODE_ENV;
      delete process.env.ALLOW_OPEN_REGISTRATION;
      const res = await request(app).post('/api/auth/register').set('X-Forwarded-For', '198.51.100.2').send(body);
      expect(res.status).toBe(403);
    });

    it('ALLOW_OPEN_REGISTRATION=true reabre em produção', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ALLOW_OPEN_REGISTRATION = 'true';
      prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: body.email });
      const res = await request(app).post('/api/auth/register').set('X-Forwarded-For', '198.51.100.3').send(body);
      expect(res.status).toBe(409); // passou da trava e caiu no "e-mail em uso"
    });
  });

  describe('POST /api/auth/login', () => {
    it('400 sem senha', async () => {
      const res = await request(app).post('/api/auth/login').send({ email: 'a@b.com' });
      expect(res.status).toBe(400);
    });

    it('shape válido passa da validação (usuário inexistente → 401)', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);
      const res = await request(app).post('/api/auth/login').send({ email: 'a@b.com', password: 'qualquer-senha' });
      expect(res.status).toBe(401);
    });

    it('procura o email em minúsculas e sem espaço, como o Google já fazia', async () => {
      prismaMock.user.findUnique.mockResolvedValue(null);
      await request(app).post('/api/auth/login').send({ email: '  Gabriela.Maia@Exemplo.COM ', password: 'qualquer-senha' });
      expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { email: 'gabriela.maia@exemplo.com' } });
    });
  });

  describe('POST /api/auth/register — email em minúsculas', () => {
    it('procura e grava o email em minúsculas', async () => {
      prismaMock.user.findUnique.mockResolvedValue({ id: 'u1', email: 'ana@exemplo.com' });
      const res = await request(app).post('/api/auth/register').set('X-Forwarded-For', '198.51.100.9').send({ email: 'Ana@Exemplo.com', password: 'senha-forte-1', name: 'Ana' });
      expect(res.status).toBe(409);
      expect(prismaMock.user.findUnique).toHaveBeenCalledWith({ where: { email: 'ana@exemplo.com' } });
    });
  });
});
