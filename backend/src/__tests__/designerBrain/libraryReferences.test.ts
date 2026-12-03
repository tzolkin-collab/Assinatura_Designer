import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { prismaMock } from '../helpers/client';

// Só arquivos do nosso armazenamento viram fetch do servidor: aqui "nosso" é o host cdn.nosso.test.
vi.mock('../../infra/r2', () => ({
  r2KeyFromUrl: (url: string) => (url.startsWith('https://cdn.nosso.test/') ? url.slice('https://cdn.nosso.test/'.length) : null),
}));

import { isReferenceAsset, listLibraryReferences, loadReferenceImages } from '../../designerBrain/libraryReferences';

const png = () => sharp({ create: { width: 1600, height: 900, channels: 3, background: '#222222' } }).png().toBuffer();

describe('referências visuais da biblioteca para o agente', () => {
  const mockFetch = vi.fn();
  beforeEach(() => {
    mockFetch.mockReset();
    vi.stubGlobal('fetch', mockFetch);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reconhece as etiquetas de referência', () => {
    expect(isReferenceAsset(['canva', 'moodboard'])).toBe(true);
    expect(isReferenceAsset(['visual-manual'])).toBe(true);
    expect(isReferenceAsset(['foto', 'canva'])).toBe(false);
    expect(isReferenceAsset(null)).toBe(false);
  });

  it('lista só imagens de referência que alguém forneceu, com o manual visual na frente', async () => {
    prismaMock.asset.findMany.mockResolvedValue([
      { name: 'Post aprovado.png', url: 'https://cdn.nosso.test/a.png', tags: ['canva', 'moodboard'] },
      { name: 'Manual.png', url: 'https://cdn.nosso.test/m.png', tags: ['visual-manual'] },
      { name: 'Outro post.png', url: 'https://cdn.nosso.test/b.png', tags: ['moodboard'] },
    ] as never);

    const refs = await listLibraryReferences(['brand-a', 'brand-base'], 8);

    expect(refs.map((r) => [r.name, r.kind])).toEqual([
      ['Manual.png', 'visual-manual'],
      ['Post aprovado.png', 'moodboard'],
      ['Outro post.png', 'moodboard'],
    ]);
    const where = prismaMock.asset.findMany.mock.calls[0]![0]!.where as Record<string, unknown>;
    expect(where.brandId).toEqual({ in: ['brand-a', 'brand-base'] });
    expect(where.fileType).toEqual({ startsWith: 'image/' });
    // Foto real: o que a IA gerou não vira referência oferecida ao agente.
    expect(where.NOT).toEqual({ source: 'ai-generated' });
  });

  it('falha de leitura não derruba o brief: segue sem referências', async () => {
    prismaMock.asset.findMany.mockRejectedValue(new Error('banco fora'));
    await expect(listLibraryReferences(['brand-a'], 8)).resolves.toEqual([]);
  });

  it('entrega a imagem reduzida, respeita o teto e não busca URL de fora do armazenamento', async () => {
    const bytes = await png();
    mockFetch.mockResolvedValue({ ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    const refs = [
      { name: 'De fora', url: 'https://outro-site.test/x.png', kind: 'moodboard' as const },
      { name: 'A', url: 'https://cdn.nosso.test/a.png', kind: 'moodboard' as const },
      { name: 'B', url: 'https://cdn.nosso.test/b.png', kind: 'moodboard' as const },
      { name: 'C', url: 'https://cdn.nosso.test/c.png', kind: 'moodboard' as const },
    ];

    const shown = await loadReferenceImages(refs, 2);

    expect(shown.map((s) => s.ref.name)).toEqual(['A', 'B']);
    expect(mockFetch.mock.calls.map((c) => c[0])).toEqual(['https://cdn.nosso.test/a.png', 'https://cdn.nosso.test/b.png']);
    const meta = await sharp(Buffer.from(shown[0]!.data, 'base64')).metadata();
    expect(meta.format).toBe('jpeg');
    expect(meta.width).toBe(768);
  });

  it('referência que não baixa é pulada, e as outras continuam', async () => {
    const bytes = await png();
    mockFetch
      .mockResolvedValueOnce({ ok: false })
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
    const shown = await loadReferenceImages(
      [
        { name: 'Quebrada', url: 'https://cdn.nosso.test/q.png', kind: 'moodboard' },
        { name: 'Boa', url: 'https://cdn.nosso.test/ok.png', kind: 'moodboard' },
      ],
      2,
    );
    expect(shown.map((s) => s.ref.name)).toEqual(['Boa']);
  });

  it('com zero imagens pedidas não busca nada', async () => {
    const shown = await loadReferenceImages([{ name: 'A', url: 'https://cdn.nosso.test/a.png', kind: 'moodboard' }], 0);
    expect(shown).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
