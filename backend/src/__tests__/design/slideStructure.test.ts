// Estrutura do deck pelo editor: duplicar, excluir, mover e reinserir, levando junto o que é guardado por índice.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prismaMock } from '../helpers/client';

vi.mock('../../design/postVersions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../design/postVersions')>()),
  snapshotPost: vi.fn(async () => ({ id: 'v1' })),
}));
vi.mock('../../design/postHelper', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../design/postHelper')>()),
  persistPostContent: vi.fn(async () => undefined),
}));
import { persistPostContent } from '../../design/postHelper';
import { snapshotPost } from '../../design/postVersions';
import { applySlideStructure, rearrangeDeck, slideStructureSchema } from '../../design/slideStructure';

const deck = () => ({
  kind: 'html-design',
  width: 1920,
  height: 1080,
  slides: [
    { id: 'a', html: '<h1>A</h1>', metadata: { nota: 'a' } },
    { id: 'b', html: '<h1>B</h1>' },
    { id: 'c', html: '<h1>C</h1>', css: '.s3-x{color:red}' },
  ],
  live: {
    version: 1,
    slides: [{ enter: [{ fx: 'rise', target: '.s1-t' }] }, {}, { enter: [{ fx: 'fade', target: '.s3-t' }] }],
  },
  motion: { preset: 'fade', perSlide: { '0': { preset: 'none' }, '2': { preset: 'zoom' } } },
});

const htmls = (c: Record<string, unknown>) => (c.slides as Array<{ html: string }>).map((s) => s.html);
const liveTargets = (c: Record<string, unknown>) =>
  ((c.live as { slides: Array<{ enter?: Array<{ target: string }> }> }).slides).map((s) => s.enter?.[0]?.target ?? null);

describe('rearrangeDeck', () => {
  it('excluir leva junto o roteiro e o ajuste de animação do slide', () => {
    const next = rearrangeDeck(deck(), { op: 'delete', index: 0 });
    expect(htmls(next)).toEqual(['<h1>B</h1>', '<h1>C</h1>']);
    // O movimento do antigo slide 3 continua no slide que era o 3 (agora 2), não escorrega para outro.
    expect(liveTargets(next)).toEqual([null, '.s3-t']);
    expect((next.motion as { perSlide: unknown }).perSlide).toEqual({ '1': { preset: 'zoom' } });
  });

  it('duplicar cria a cópia logo depois, com o mesmo movimento, e as duas ficam independentes', () => {
    const next = rearrangeDeck(deck(), { op: 'duplicate', index: 2 });
    expect(htmls(next)).toEqual(['<h1>A</h1>', '<h1>B</h1>', '<h1>C</h1>', '<h1>C</h1>']);
    expect(liveTargets(next)).toEqual(['.s1-t', null, '.s3-t', '.s3-t']);
    const slides = next.slides as Array<Record<string, unknown>>;
    expect(slides[3]).not.toBe(slides[2]);
    expect(slides[3]!.css).toBe('.s3-x{color:red}');
  });

  it('mover reordena slides, roteiro e ajustes na mesma ordem', () => {
    const next = rearrangeDeck(deck(), { op: 'move', index: 2, to: 0 });
    expect(htmls(next)).toEqual(['<h1>C</h1>', '<h1>A</h1>', '<h1>B</h1>']);
    expect(liveTargets(next)).toEqual(['.s3-t', '.s1-t', null]);
    expect((next.motion as { perSlide: unknown }).perSlide).toEqual({ '0': { preset: 'zoom' }, '1': { preset: 'none' } });
  });

  it('o id da linha antiga não é regravado e o metadata vai explícito, sem ficar preso à posição', () => {
    const next = rearrangeDeck(deck(), { op: 'move', index: 0, to: 2 });
    const slides = next.slides as Array<Record<string, unknown>>;
    expect(slides.every((s) => !('id' in s))).toBe(true);
    expect(slides.map((s) => s.metadata)).toEqual([{}, {}, { nota: 'a' }]);
  });

  it('inserir sanitiza o HTML que veio do navegador e aceita o movimento que o slide tinha', () => {
    const next = rearrangeDeck(deck(), {
      op: 'insert',
      index: 1,
      slide: { html: '<h1 onclick="x()">Volta</h1><script>alert(1)</script>' },
      live: { enter: [{ fx: 'rise', target: '.s9-t' }] },
    });
    expect(htmls(next)).toHaveLength(4);
    expect(htmls(next)[1]).toContain('Volta');
    expect(htmls(next)[1]).not.toMatch(/script|onclick/);
    expect(liveTargets(next)).toEqual(['.s1-t', '.s9-t', null, '.s3-t']);
  });

  it('não deixa a peça sem slide nem aceita índice que não existe', () => {
    const um = { ...deck(), slides: [{ html: '<h1>A</h1>' }] };
    expect(() => rearrangeDeck(um, { op: 'delete', index: 0 })).toThrow(/pelo menos um slide/);
    expect(() => rearrangeDeck(deck(), { op: 'delete', index: 9 })).toThrow(/fora do limite/);
    expect(() => rearrangeDeck(deck(), { op: 'move', index: 0, to: 9 })).toThrow(/fora do limite/);
  });

  it('peça sem roteiro continua sem roteiro', () => {
    const { live: _l, motion: _m, ...semMovimento } = deck();
    const next = rearrangeDeck(semMovimento, { op: 'duplicate', index: 0 });
    expect(next.live).toBeUndefined();
    expect(next.motion).toBeUndefined();
  });

  it('o corpo é validado: operação desconhecida e índice negativo não passam', () => {
    expect(slideStructureSchema.safeParse({ op: 'apagar-tudo', index: 0 }).success).toBe(false);
    expect(slideStructureSchema.safeParse({ op: 'delete', index: -1 }).success).toBe(false);
    expect(slideStructureSchema.safeParse({ op: 'move', index: 0 }).success).toBe(false);
  });
});

describe('applySlideStructure', () => {
  const post = () => ({
    id: 'post-1',
    content: { kind: 'html-design', width: 1920, height: 1080, fonts: ['Inter'] },
    slides: [
      { id: 's0', position: 0, contentJson: { html: '<h1>A</h1>' }, metadata: null },
      { id: 's1', position: 1, contentJson: { html: '<h1>B</h1>' }, metadata: null },
    ],
  });

  beforeEach(() => {
    vi.mocked(snapshotPost).mockClear();
    vi.mocked(persistPostContent).mockClear();
    prismaMock.post.findFirst.mockResolvedValue(post() as never);
  });

  it('guarda a versão antes de gravar; excluir tem ponto de volta garantido', async () => {
    await applySlideStructure({ postId: 'post-1', op: { op: 'delete', index: 1 }, userId: 'u1' });

    expect(snapshotPost).toHaveBeenCalledWith('post-1', { source: 'MANUAL', label: 'Antes de excluir o slide 2', userId: 'u1' });
    expect(vi.mocked(snapshotPost).mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(persistPostContent).mock.invocationCallOrder[0]!);
    const gravado = vi.mocked(persistPostContent).mock.calls[0]![1] as { slides: Array<{ html: string }> };
    expect(gravado.slides.map((s) => s.html)).toEqual(['<h1>A</h1>']);
  });

  it('as outras operações usam a versão comum do editor', async () => {
    await applySlideStructure({ postId: 'post-1', op: { op: 'duplicate', index: 0 } });
    expect(vi.mocked(snapshotPost).mock.calls[0]![1]).toMatchObject({ source: 'EDITOR' });
  });

  it('peça que não é html-design é recusada sem gravar', async () => {
    prismaMock.post.findFirst.mockResolvedValue({ ...post(), content: { kind: 'ir-design' } } as never);
    await expect(applySlideStructure({ postId: 'post-1', op: { op: 'delete', index: 0 } })).rejects.toMatchObject({ statusCode: 400 });
    expect(persistPostContent).not.toHaveBeenCalled();
  });

  it('post que não existe dá 404', async () => {
    prismaMock.post.findFirst.mockResolvedValue(null as never);
    await expect(applySlideStructure({ postId: 'x', op: { op: 'delete', index: 0 } })).rejects.toMatchObject({ statusCode: 404 });
  });
});
