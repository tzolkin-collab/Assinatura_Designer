// O agente externo enxerga as referências do projeto, sabe guardar uma nova e recebe o ciclo inteiro nas instruções.
import '../helpers/client'; // mocka prisma e redis do processo de teste (precisa vir antes do resto)
import { beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import type request from 'supertest';
import { prismaMock } from '../helpers/client';
import { buildHarness, callTool, connect, mcpPost, type Harness } from './harness';

vi.mock('../../media/assetStore', () => ({
  storeBrandAsset: vi.fn(async (input: { fileName: string; mimeType: string; buffer: Buffer }) => ({
    id: 'asset-1',
    name: input.fileName,
    url: 'https://cdn.example.test/brands/brand-a/asset-1.png',
    fileType: input.mimeType,
    width: 2,
    height: 2,
    sizeBytes: input.buffer.length,
  })),
}));
vi.mock('../../middleware/rateLimit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../middleware/rateLimit')>()),
  consumeRateLimit: vi.fn(async () => ({ allowed: true, retryAfterSec: 0 })),
}));
// As imagens têm teste próprio (designerBrain/libraryReferences); aqui interessa o que o brief entrega.
vi.mock('../../designerBrain/libraryReferences', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../designerBrain/libraryReferences')>();
  return {
    ...actual,
    loadReferenceImages: vi.fn(async (refs: Array<{ name: string; url: string; kind: string }>, max: number) =>
      refs.slice(0, max).map((ref) => ({ ref, data: 'aW1n', mimeType: 'image/jpeg' as const })),
    ),
  };
});
import { loadReferenceImages } from '../../designerBrain/libraryReferences';
import { storeBrandAsset } from '../../media/assetStore';
import { SERVER_INSTRUCTIONS } from '../../mcp/server';
import { MCP_TOOLS } from '../../mcp/tools/index';

let h: Harness;

const result = (res: request.Response) =>
  res.body.result as {
    isError?: boolean;
    content: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
    structuredContent?: Record<string, any>;
  };

const REFS = [
  { name: 'Manual.png', url: 'https://cdn.example.test/m.png', tags: ['visual-manual'] },
  { name: 'Post do Canva.png', url: 'https://cdn.example.test/p1.png', tags: ['canva', 'moodboard'] },
  { name: 'Outro post.png', url: 'https://cdn.example.test/p2.png', tags: ['moodboard'] },
];

beforeEach(() => {
  h = buildHarness();
  h.addMember('user-1', 'brand-a', 'EDITOR');
  vi.mocked(loadReferenceImages).mockClear();
  vi.mocked(storeBrandAsset).mockClear();
});

describe('get_designer_brief: referências visuais', () => {
  it('lista as referências, mostra as primeiras como imagem e diz que não entram em slide', async () => {
    prismaMock.asset.findMany.mockResolvedValue(REFS as never);
    const flow = await connect(h);
    const r = result(await mcpPost(h.app, flow.accessToken, callTool('get_designer_brief', { brandSlug: 'marca-a' })));

    expect(r.isError).toBeFalsy();
    const s = r.structuredContent!;
    expect(s.references).toEqual([
      { name: 'Manual.png', url: 'https://cdn.example.test/m.png', kind: 'visual-manual', shown: true },
      { name: 'Post do Canva.png', url: 'https://cdn.example.test/p1.png', kind: 'moodboard', shown: true },
      { name: 'Outro post.png', url: 'https://cdn.example.test/p2.png', kind: 'moodboard', shown: false },
    ]);
    expect(s.referenceRule).toMatch(/não as coloque num slide/);
    // O padrão são duas imagens, depois do texto.
    expect(r.content.filter((c) => c.type === 'image')).toHaveLength(2);
    expect(r.content[0]!.text).toContain('REFERÊNCIAS VISUAIS (3)');
    expect(r.content[0]!.text).toContain('Post do Canva.png (peça de referência) [imagem abaixo]');
    // Referência não é oferecida como arquivo usável.
    expect(s.assets.map((a: { url: string }) => a.url)).not.toContain('https://cdn.example.test/p1.png');
  });

  it('referenceImages: 0 só lista, sem imagem', async () => {
    prismaMock.asset.findMany.mockResolvedValue(REFS as never);
    const flow = await connect(h);
    const r = result(
      await mcpPost(h.app, flow.accessToken, callTool('get_designer_brief', { brandSlug: 'marca-a', referenceImages: 0 })),
    );
    expect(r.content.filter((c) => c.type === 'image')).toHaveLength(0);
    expect(r.structuredContent!.references.every((x: { shown: boolean }) => x.shown === false)).toBe(true);
  });

  it('sem referência marcada, o brief diz isso em vez de calar', async () => {
    prismaMock.asset.findMany.mockResolvedValue([] as never);
    const flow = await connect(h);
    const r = result(await mcpPost(h.app, flow.accessToken, callTool('get_designer_brief', { brandSlug: 'marca-a' })));
    expect(r.structuredContent!.references).toEqual([]);
    expect(r.content[0]!.text).toContain('Referências visuais: nenhuma marcada');
  });
});

describe('upload_asset: guardar como referência', () => {
  it('reference: true grava a etiqueta que o Cérebro e o brief leem', async () => {
    const flow = await connect(h, { scope: 'designer.write', scopes: ['designer.write'], brandSlugs: ['marca-a'] });
    const dataBase64 = (await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } }).png().toBuffer()).toString('base64');
    const r = result(
      await mcpPost(
        h.app,
        flow.accessToken,
        callTool('upload_asset', { brandSlug: 'marca-a', fileName: 'exemplo.png', mimeType: 'image/png', dataBase64, tags: ['canva'], reference: true }),
      ),
    );
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent!.reference).toBe(true);
    expect(storeBrandAsset).toHaveBeenCalledWith(expect.objectContaining({ tags: ['canva', 'moodboard'] }));
    expect(r.content[0]!.text).toMatch(/não a use como imagem de slide/);
  });
});

describe('list_assets', () => {
  it('marca o que é referência', async () => {
    prismaMock.brand.findUnique.mockResolvedValueOnce({ parentBrandId: null } as never);
    prismaMock.asset.findMany.mockResolvedValue([
      { id: '1', name: 'Foto.jpg', url: 'https://cdn.example.test/f.jpg', fileType: 'image/jpeg', source: 'upload', tags: ['foto'], width: 10, height: 10, brandId: 'brand-a' },
      { id: '2', name: 'Ref.png', url: 'https://cdn.example.test/r.png', fileType: 'image/png', source: 'canva', tags: ['canva', 'moodboard'], width: 10, height: 10, brandId: 'brand-a' },
    ] as never);
    const flow = await connect(h);
    const r = result(await mcpPost(h.app, flow.accessToken, callTool('list_assets', { brandSlug: 'marca-a' })));
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent!.assets.map((a: { reference: boolean }) => a.reference)).toEqual([false, true]);
    expect(r.content[0]!.text).toContain('(REFERÊNCIA: não entra em slide)');
  });
});

describe('instruções do servidor', () => {
  it('cobrem o ciclo inteiro e só citam ferramentas que existem', () => {
    const existentes = new Set(MCP_TOOLS.map((t) => t.name));
    const citadas = [...new Set(SERVER_INSTRUCTIONS.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? [])];
    expect(citadas.filter((n) => !existentes.has(n))).toEqual([]);
    for (const etapa of [
      'list_brands', 'get_designer_brief', 'save_presentation', 'render_slides', 'update_slide',
      'get_photo_slots', 'set_slide_photo', 'upload_asset', 'set_live_motion', 'export_file',
      'export_to_canva', 'create_version', 'restore_version',
    ]) {
      expect(SERVER_INSTRUCTIONS).toContain(etapa);
    }
    expect(SERVER_INSTRUCTIONS).toMatch(/CANVA/);
    expect(SERVER_INSTRUCTIONS).toMatch(/texto aprovado vale literalmente/);
  });
});
