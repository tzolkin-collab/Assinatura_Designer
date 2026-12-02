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
const duplicate = (body: unknown = {}) =>
  request(app).post('/api/posts/post-1/duplicate').set('Authorization', 'Bearer token').send(body as object);

const original = {
  id: 'post-1',
  name: 'O Empreendedor que Cresce',
  type: 'PRESENTATION',
  status: 'READY',
  previewUrl: null,
  brandId: 'brand-1',
  folderId: 'folder-1',
  publicSlug: 'abc123',
  publishedAt: new Date('2026-12-01'),
  canvaDesignId: 'canva-1',
  hostingConfig: { autoplay: true },
  content: {
    kind: 'html-design',
    width: 1920,
    height: 1080,
    mcp: { userId: 'agente-1' },
    finalGate: { blocking: ['Texto diverge do aprovado.'], notes: [] },
  },
  slides: [
    { id: 's1', postId: 'post-1', contentJson: { html: '<h1>1</h1>' }, htmlRender: '<h1>1</h1>', position: 0, metadata: { title: 'Capa' } },
    { id: 's2', postId: 'post-1', contentJson: { html: '<h1>2</h1>' }, htmlRender: null, position: 1, metadata: null },
  ],
};

describe('POST /api/posts/:id/duplicate', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockedVerify.mockReturnValue({ userId: 'user-1' });
    prismaMock.post.create.mockResolvedValue({ id: 'post-2', name: 'x', brandId: 'brand-1' } as never);
  });

  it('cria uma peça nova com os mesmos slides, na mesma marca e pasta', async () => {
    prismaMock.post.findFirst.mockResolvedValue(original as never);
    const res = await duplicate();

    expect(res.status).toBe(201);
    expect(res.body.data.id).toBe('post-2');
    const data = (prismaMock.post.create.mock.calls[0]![0] as any).data;
    expect(data.name).toBe('O Empreendedor que Cresce (cópia)');
    expect(data.brandId).toBe('brand-1');
    expect(data.folderId).toBe('folder-1');
    expect(data.createdById).toBe('user-1');
    expect(data).not.toHaveProperty('id');
    expect(data.slides.create).toEqual([
      { contentJson: { html: '<h1>1</h1>' }, htmlRender: '<h1>1</h1>', position: 0, metadata: { title: 'Capa' } },
      { contentJson: { html: '<h1>2</h1>' }, htmlRender: null, position: 1, metadata: undefined },
    ]);
  });

  it('nasce despublicada e sem vínculo com o Canva', async () => {
    prismaMock.post.findFirst.mockResolvedValue(original as never);
    await duplicate();
    const data = (prismaMock.post.create.mock.calls[0]![0] as any).data;
    expect(data).not.toHaveProperty('publicSlug');
    expect(data).not.toHaveProperty('publishedAt');
    expect(data).not.toHaveProperty('canvaDesignId');
  });

  it('não passa a peça para o agente da original, mas mantém a trava de rascunho', async () => {
    prismaMock.post.findFirst.mockResolvedValue(original as never);
    await duplicate();
    const content = (prismaMock.post.create.mock.calls[0]![0] as any).data.content;
    expect(content).not.toHaveProperty('mcp');
    expect(content.finalGate).toEqual(original.content.finalGate);
  });

  it('usa o nome enviado', async () => {
    prismaMock.post.findFirst.mockResolvedValue(original as never);
    await duplicate({ name: '  Versão com motion  ' });
    expect((prismaMock.post.create.mock.calls[0]![0] as any).data.name).toBe('Versão com motion');
  });

  it('exige ser editor da marca: quem não é recebe 404', async () => {
    prismaMock.post.findFirst.mockResolvedValue(null as never);
    const res = await duplicate();
    expect(res.status).toBe(404);
    const where = (prismaMock.post.findFirst.mock.calls[0]![0] as any).where;
    expect(where.brand).toBeDefined();
    expect(prismaMock.post.create).not.toHaveBeenCalled();
  });

  it('recusa peça que ainda está sendo gerada', async () => {
    prismaMock.post.findFirst.mockResolvedValue({ ...original, status: 'GENERATING' } as never);
    const res = await duplicate();
    expect(res.status).toBe(409);
    expect(prismaMock.post.create).not.toHaveBeenCalled();
  });
});
