// render_slides: o agente VÊ o que desenhou e recebe a conferência medida.
// Transporte e OAuth reais do harness; o Chromium e a montagem do deck são simulados.
import '../helpers/client'; // mocka prisma e redis do processo de teste (precisa vir antes do resto)
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type request from 'supertest';
import sharp from 'sharp';
import { prismaMock } from '../helpers/client';
import { buildHarness, callTool, connect, mcpPost, type Harness } from './harness';

vi.mock('../../export/htmlRaster', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../export/htmlRaster')>()),
  scanAndShoot: vi.fn(),
}));
vi.mock('../../design/renderableDeck', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../design/renderableDeck')>()),
  resolveRenderableDeckWithFonts: vi.fn(),
}));
import { scanAndShoot } from '../../export/htmlRaster';
import { resolveRenderableDeckWithFonts } from '../../design/renderableDeck';

const POST_ID = '33333333-3333-4333-8333-333333333333';
let h: Harness;
let png: Buffer;

type Result = {
  isError?: boolean;
  content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
  structuredContent?: Record<string, any>;
};
const result = (res: request.Response) => res.body.result as Result;

function deckOf(count: number) {
  return { width: 1920, height: 1080, count, docAt: (i: number) => `<doc ${i + 1}>` };
}

beforeAll(async () => {
  png = await sharp({ create: { width: 1920, height: 1080, channels: 3, background: '#410C1C' } }).png().toBuffer();
});

beforeEach(() => {
  h = buildHarness();
  h.addMember('user-1', 'brand-a', 'VIEWER'); // ver a peça é leitura: o papel mais baixo basta
  vi.mocked(scanAndShoot).mockReset();
  vi.mocked(resolveRenderableDeckWithFonts).mockReset();
  prismaMock.post.findFirst.mockResolvedValue({ id: POST_ID, name: 'Deck A', content: { kind: 'html-design' }, slides: [] } as never);
  vi.mocked(resolveRenderableDeckWithFonts).mockResolvedValue(deckOf(3));
  vi.mocked(scanAndShoot).mockImplementation(async (doc: string) => ({
    scan: doc === '<doc 2>' ? [{ kind: 'texto_cortado', text: 'Descubra seu perfil', detail: 'o texto passa 115px da caixa que o recorta' }] : [],
    png,
  }));
});

const call = async (args: Record<string, unknown>) => {
  const flow = await connect(h);
  return result(await mcpPost(h.app, flow.accessToken, callTool('render_slides', { brandSlug: 'marca-a', postId: POST_ID, ...args })));
};

describe('render_slides', () => {
  it('devolve uma imagem por slide, na ordem, e a conferência medida', async () => {
    const r = await call({ slides: [2, 1] });
    expect(r.isError).toBeFalsy();
    const images = r.content.filter((c) => c.type === 'image');
    expect(images).toHaveLength(2);
    expect(images[0]!.mimeType).toBe('image/jpeg');
    const meta = await sharp(Buffer.from(images[0]!.data!, 'base64')).metadata();
    expect(meta.width).toBe(1024); // reduzida para caber no contexto do agente
    expect(vi.mocked(scanAndShoot).mock.calls.map((c) => c[0])).toEqual(['<doc 1>', '<doc 2>']);

    const s = r.structuredContent!;
    expect(s.slides).toEqual([
      { index: 1, issues: [] },
      { index: 2, issues: [{ kind: 'texto_cortado', text: 'Descubra seu perfil', detail: 'o texto passa 115px da caixa que o recorta' }] },
    ]);
    expect(s.issuesTotal).toBe(1);
    const text = r.content[0]!.text!;
    expect(text).toContain('Slide 2 · texto_cortado');
    expect(text).toContain('nunca com peças geradas antes');
  });

  it('sem `slides`, renderiza os 6 primeiros e avisa que há mais', async () => {
    vi.mocked(resolveRenderableDeckWithFonts).mockResolvedValue(deckOf(18));
    const r = await call({});
    expect(r.content.filter((c) => c.type === 'image')).toHaveLength(6);
    expect(r.structuredContent!.slideCount).toBe(18);
    expect(r.content[0]!.text).toContain('A peça tem 18 slides');
  });

  it('slide que não existe é listado, e não renderizado', async () => {
    const r = await call({ slides: [3, 9] });
    expect(r.structuredContent!.notRendered).toEqual([9]);
    expect(r.content.filter((c) => c.type === 'image')).toHaveLength(1);
  });

  it('recusa quando nenhum slide pedido existe', async () => {
    const r = await call({ slides: [7] });
    expect(r.isError).toBe(true);
    expect(scanAndShoot).not.toHaveBeenCalled();
  });

  it('mais de 6 slides por chamada é recusado pelo schema', async () => {
    const r = await call({ slides: [1, 2, 3, 4, 5, 6, 7] });
    expect(r.isError).toBe(true);
    expect(scanAndShoot).not.toHaveBeenCalled();
  });

  it('só procura a peça na marca autorizada', async () => {
    prismaMock.post.findFirst.mockResolvedValue(null);
    const r = await call({});
    expect(r.isError).toBe(true);
    expect((prismaMock.post.findFirst.mock.calls.at(-1)![0] as any).where).toMatchObject({ id: POST_ID, brandId: 'brand-a' });
  });

  it('peça sem HTML renderizável é recusada', async () => {
    vi.mocked(resolveRenderableDeckWithFonts).mockResolvedValue(null);
    const r = await call({});
    expect(r.isError).toBe(true);
    expect(r.content[0]!.text).toContain('não tem slides em HTML');
  });
});
