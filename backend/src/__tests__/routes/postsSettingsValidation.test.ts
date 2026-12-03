import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import request from 'supertest';
import { prismaMock } from '../helpers/client';
import { app } from '../../app';
import jwt from 'jsonwebtoken';

vi.mock('jsonwebtoken', () => ({
  default: {
    verify: vi.fn(),
    sign: vi.fn(() => 'jwt-assinado'),
    JsonWebTokenError: class JsonWebTokenError extends Error {},
  },
}));

const mockedVerify = jwt.verify as unknown as Mock;
const auth = (r: request.Test) => r.set('Authorization', 'Bearer token');

describe('posts/settings — validação de corpo (zod)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockedVerify.mockReturnValue({ userId: 'user-1' });
    prismaMock.brand.findUnique.mockResolvedValue({ id: 'brand-1', slug: 'minha-marca' });
    prismaMock.brandMember.findUnique.mockResolvedValue({ role: 'EDITOR' });
  });

  describe('POST /api/posts/:id/export-file', () => {
    it('400 com formato inválido, antes de tocar o banco', async () => {
      const res = await auth(request(app).post('/api/posts/post-1/export-file').send({ format: 'gif' }));
      expect(res.status).toBe(400);
      expect(res.body.error.message).toContain("format deve ser");
      expect(prismaMock.post.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/posts/:id/versions', () => {
    it('400 quando label não é string (antes virava erro 500 no .trim())', async () => {
      const res = await auth(request(app).post('/api/posts/post-1/versions').send({ label: 123 }));
      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/posts/:id/export-canva', () => {
    it('400 quando slideIndex não é número', async () => {
      const res = await auth(request(app).post('/api/posts/post-1/export-canva').send({ slideIndex: 'primeiro' }));
      expect(res.status).toBe(400);
      expect(prismaMock.post.findFirst).not.toHaveBeenCalled();
    });
  });

  describe('POST /api/posts/:id/publish — validação de hostingConfig.motion', () => {
    it('400 quando hostingConfig.motion traz preset inválido', async () => {
      const res = await auth(
        request(app)
          .post('/api/posts/post-1/publish')
          .send({ hostingConfig: { motion: { preset: 'maluco' } } }),
      );
      expect(res.status).toBe(400);
      expect(prismaMock.post.findFirst).not.toHaveBeenCalled();
    });

    it('aceita hostingConfig.motion válido e consulta o post para publicar', async () => {
      prismaMock.post.findFirst.mockResolvedValue(null);
      const res = await auth(
        request(app)
          .post('/api/posts/post-1/publish')
          .send({
            hostingConfig: {
              autoplay: true,
              showCounter: true,
              motion: { preset: 'editorial', transition: 'deck-spring', speed: 'fast', slideDurationSec: 4 },
            },
          }),
      );
      expect(res.status).toBe(404);
      expect(prismaMock.post.findFirst).toHaveBeenCalled();
    });
  });

  describe('rotas de referências (pesquisa de concorrentes removida)', () => {
    it.each([
      ['get', '/api/settings/minha-marca/referencias'],
      ['post', '/api/settings/minha-marca/referencias'],
      ['patch', '/api/settings/minha-marca/referencias/ref-1'],
      ['post', '/api/settings/minha-marca/referencias/ref-1/sync'],
      ['post', '/api/settings/minha-marca/referencias/ref-1/upload-imagem'],
      ['delete', '/api/settings/minha-marca/referencias/ref-1'],
    ] as const)('%s %s não existe mais (404) e não toca a tabela Reference', async (metodo, rota) => {
      const res = await auth(request(app)[metodo](rota).send({ name: 'X', analysisUrl: 'https://exemplo.com' }));
      expect(res.status).toBe(404);
      expect(prismaMock.reference.findMany).not.toHaveBeenCalled();
      expect(prismaMock.reference.create).not.toHaveBeenCalled();
      expect(prismaMock.reference.update).not.toHaveBeenCalled();
      expect(prismaMock.reference.deleteMany).not.toHaveBeenCalled();
    });
  });
});
