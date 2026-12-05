import { describe, it, expect, vi, beforeEach } from 'vitest';
import { prismaMock } from '../helpers/client';

vi.mock('../../infra/r2', () => ({
  uploadFileToR2: vi.fn(async () => 'https://r2.example.com/brands/brand-1/generated/gerado.png'),
}));

vi.mock('../../ai/geminiRetry', () => ({
  generateWithRetry: vi.fn(),
  humanizeGeminiError: vi.fn((err) => err),
}));

const { mockGenerateContent } = vi.hoisted(() => ({ mockGenerateContent: vi.fn() }));
vi.mock('@google/genai', () => ({
  GoogleGenAI: class {
    models = { generateContent: mockGenerateContent };
  },
}));

vi.mock('../../media/unsplash', () => ({
  searchUnsplashPhoto: vi.fn(async () => null),
}));

import { resolveSlideImages, resolveImageCandidateDecisions, shouldPreferUnsplashForCost, isReservedPhotoAreaHint } from '../../media/imageResolver';
import { redis } from '../../infra/redis';
import { config } from '../../config';
import { generateWithRetry } from '../../ai/geminiRetry';
import { uploadFileToR2 } from '../../infra/r2';
import { searchUnsplashPhoto } from '../../media/unsplash';

const skeletonBase = (overrides: Partial<{ imageHint: string }>[] = []) => [
  { title: 'Capa', goal: 'Abrir', layout_type: 'title-hero', order: 1, ...overrides[0] },
  { title: 'Produto', goal: 'Mostrar', layout_type: 'content-split', order: 2, ...overrides[1] },
  { title: 'Encerramento', goal: 'CTA', layout_type: 'closing', order: 3, ...overrides[2] },
];

const baseParams = {
  brandId: 'brand-1',
  brandName: 'Marca X',
  brandColors: ['#111111', '#ffffff'],
  width: 1080,
  height: 1080,
  postId: 'post-1',
};

const fakeImageResponse = () => ({
  ok: true,
  headers: { get: (h: string) => (h === 'content-type' ? 'image/png' : null) },
  arrayBuffer: async () => new TextEncoder().encode('fake-png-bytes').buffer,
});

describe('resolveSlideImages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.asset.findMany.mockResolvedValue([]);
    vi.stubGlobal('fetch', vi.fn(async () => fakeImageResponse()));
  });

  it('não chama nada quando nenhum slide tem imageHint', async () => {
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton: skeletonBase() });
    expect(result.size).toBe(0);
    expect(generateWithRetry).not.toHaveBeenCalled();
    expect(prismaMock.asset.findMany).not.toHaveBeenCalled();
  });

  it('reaproveita um asset existente quando o modelo decide "reuse" com URL válida', async () => {
    prismaMock.asset.findMany.mockResolvedValue([
      { url: 'https://cdn.example.com/logo.png', name: 'Logo oficial', tags: ['logo'] },
    ]);
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 1, action: 'reuse', assetUrl: 'https://cdn.example.com/logo.png' },
      ]),
    });

    const skeleton = skeletonBase([{}, { imageHint: 'logo da marca em destaque' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(result.get(1)).toEqual({ imageUrl: 'https://cdn.example.com/logo.png' });
    expect(mockGenerateContent).not.toHaveBeenCalled();
    expect(prismaMock.asset.create).not.toHaveBeenCalled();
  });

  it('reuse com confidence "medium" NÃO decide sozinho — vira candidato pendente pro usuário aprovar', async () => {
    prismaMock.asset.findMany.mockResolvedValue([
      { url: 'https://cdn.example.com/talvez.png', name: 'foto-generica-escritorio.jpg', tags: [] },
    ]);
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 1, action: 'reuse', assetUrl: 'https://cdn.example.com/talvez.png', confidence: 'medium' },
      ]),
    });

    const skeleton = skeletonBase([{}, { imageHint: 'pessoa sorrindo no escritório' }]);
    const { resolved, pendingCandidates } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(resolved.has(1)).toBe(false);
    expect(pendingCandidates).toEqual([{
      slideIndex: 1,
      hint: 'pessoa sorrindo no escritório',
      assetUrl: 'https://cdn.example.com/talvez.png',
      assetName: 'foto-generica-escritorio.jpg',
    }]);
  });

  it('reuse com confidence "high" (ou sem confidence, default) aplica direto — sem pausar', async () => {
    prismaMock.asset.findMany.mockResolvedValue([
      { url: 'https://cdn.example.com/exato.png', name: 'logo-oficial.png', tags: [] },
    ]);
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 1, action: 'reuse', assetUrl: 'https://cdn.example.com/exato.png', confidence: 'high' },
      ]),
    });

    const skeleton = skeletonBase([{}, { imageHint: 'logo da marca' }]);
    const { resolved, pendingCandidates } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(resolved.get(1)).toEqual({ imageUrl: 'https://cdn.example.com/exato.png' });
    expect(pendingCandidates).toEqual([]);
  });

  it('baixa os assets existentes e manda como imagem (inlineData) na decisão de reuso, não só nome/tags', async () => {
    prismaMock.asset.findMany.mockResolvedValue([
      { url: 'https://cdn.example.com/produto.jpg', name: 'produto-final-v2.jpg', tags: [] },
    ]);
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([{ slideIndex: 1, action: 'skip' }]),
    });

    const skeleton = skeletonBase([{}, { imageHint: 'foto do produto em uso' }]);
    await resolveSlideImages({ ...baseParams, skeleton });

    expect(fetch).toHaveBeenCalledWith('https://cdn.example.com/produto.jpg', expect.anything());
    const call = (generateWithRetry as ReturnType<typeof vi.fn>).mock.calls[0];
    const parts = call[1].contents[0].parts as Array<{ inlineData?: { mimeType: string; data: string } }>;
    expect(parts.some((p) => p.inlineData?.mimeType === 'image/png')).toBe(true);
  });

  it('ignora "reuse" quando a URL não está na lista oferecida (modelo alucinou)', async () => {
    prismaMock.asset.findMany.mockResolvedValue([
      { url: 'https://cdn.example.com/real.png', name: 'Real', tags: [] },
    ]);
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 1, action: 'reuse', assetUrl: 'https://cdn.example.com/inventada.png' },
      ]),
    });

    const skeleton = skeletonBase([{}, { imageHint: 'algo' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(result.has(1)).toBe(false);
  });

  it('gera uma foto, sobe pro R2 e salva na biblioteca como ai-generated', async () => {
    // 1ª chamada: decisão do plano de imagens. 2ª+ (default): autoverificação de
    // coerência da foto gerada — "aprovado" pra não cair no fallback do Unsplash.
    (generateWithRetry as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        text: JSON.stringify([
          { slideIndex: 1, action: 'generate-photo', generatePrompt: 'produto em uso, luz natural' },
        ]),
      })
      .mockResolvedValue({ text: 'aprovado' });
    mockGenerateContent.mockResolvedValue({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }] } }],
    });
    prismaMock.asset.create.mockResolvedValue({ id: 'a1' });

    const skeleton = skeletonBase([{}, { imageHint: 'foto do produto' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(result.get(1)?.imageUrl).toBe('https://r2.example.com/brands/brand-1/generated/gerado.png');
    expect(uploadFileToR2).toHaveBeenCalledTimes(1);
    expect(prismaMock.asset.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ brandId: 'brand-1', source: 'ai-generated', postId: 'post-1' }),
      }),
    );
  });

  it('respeita o teto de gerações por deck — além do teto, o slide fica sem imagem', async () => {
    const { config } = await import('../../config.js');
    const original = config.maxGeneratedImagesPerDeck;
    (config as any).maxGeneratedImagesPerDeck = 1;

    (generateWithRetry as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        text: JSON.stringify([
          { slideIndex: 0, action: 'generate-photo', generatePrompt: 'cena 1' },
          { slideIndex: 1, action: 'generate-photo', generatePrompt: 'cena 2' },
        ]),
      })
      .mockResolvedValue({ text: 'aprovado' });
    mockGenerateContent.mockResolvedValue({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }] } }],
    });
    prismaMock.asset.create.mockResolvedValue({ id: 'a1' });

    const skeleton = skeletonBase([{ imageHint: 'cena 1' }, { imageHint: 'cena 2' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(result.size).toBe(1);
    expect(mockGenerateContent).toHaveBeenCalledTimes(1);

    (config as any).maxGeneratedImagesPerDeck = original;
  });

  it('nunca lança — plano de imagens falhando não derruba a geração do deck', async () => {
    (generateWithRetry as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('Gemini fora do ar'));
    const skeleton = skeletonBase([{}, { imageHint: 'algo' }]);

    await expect(resolveSlideImages({ ...baseParams, skeleton })).resolves.toEqual({ resolved: new Map(), pendingCandidates: [] });
  });

  it('backstop: ignora "generate-photo" se allowGeneratedGraphics=false mesmo se o modelo escolher essa ação', async () => {
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 1, action: 'generate-photo', generatePrompt: 'cena qualquer' },
      ]),
    });

    const skeleton = skeletonBase([{}, { imageHint: 'foto do produto' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton, allowGeneratedGraphics: false });

    expect(result.size).toBe(0);
    expect(mockGenerateContent).not.toHaveBeenCalled();
    expect(uploadFileToR2).not.toHaveBeenCalled();
  });

  it('foto reprovada na autoverificação de coerência cai pro Unsplash em vez de usar a foto ruim', async () => {
    (generateWithRetry as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({
        text: JSON.stringify([
          { slideIndex: 1, action: 'generate-photo', generatePrompt: 'pessoa sorrindo no escritório' },
        ]),
      })
      .mockResolvedValueOnce({ text: 'reprovado' }); // autoverificação reprova a foto gerada
    mockGenerateContent.mockResolvedValue({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }] } }],
    });
    (searchUnsplashPhoto as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      url: 'https://r2.example.com/brands/brand-1/generated/unsplash-x.jpg',
      photographerName: 'Fotógrafo Y',
      photographerProfileUrl: 'https://unsplash.com/@y',
      photoPageUrl: 'https://unsplash.com/photos/x',
    });
    prismaMock.asset.create.mockResolvedValue({ id: 'a1' });

    const skeleton = skeletonBase([{}, { imageHint: 'foto de pessoa' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(result.get(1)?.imageUrl).toBe('https://r2.example.com/brands/brand-1/generated/unsplash-x.jpg');
    // A foto gerada (reprovada) NUNCA é enviada pro R2 — só a do Unsplash.
    expect(uploadFileToR2).not.toHaveBeenCalled();
    expect(prismaMock.asset.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ source: 'unsplash', name: expect.stringContaining('Fotógrafo Y') }),
      }),
    );
  });

  it('gasto de IA da marca acima do teto: prefere Unsplash a gerar mais uma foto', async () => {
    const aiBudget = await import('../../ai/aiBudget.js');
    const usageSpy = vi.spyOn(aiBudget, 'getUsage').mockResolvedValue({
      globalTokens: 0, globalBudget: 0, brandSlug: 'marca-x', brandTokens: 900_000, brandBudget: 1_000_000,
      models: [], cost: { usd: 0, brl: 0 }, currency: 'USD', taxRate: 0,
    } as any);
    const aiContext = await import('../../ai/aiContext.js');
    const contextSpy = vi.spyOn(aiContext, 'getAiContext').mockReturnValue({ brandSlug: 'marca-x' });

    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      text: JSON.stringify([
        { slideIndex: 1, action: 'generate-photo', generatePrompt: 'produto em uso' },
      ]),
    });
    (searchUnsplashPhoto as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      url: 'https://r2.example.com/brands/brand-1/generated/unsplash-z.jpg',
      photographerName: 'Fotógrafo Z',
      photographerProfileUrl: 'https://unsplash.com/@z',
      photoPageUrl: 'https://unsplash.com/photos/z',
    });

    const skeleton = skeletonBase([{}, { imageHint: 'foto do produto' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(result.get(1)?.imageUrl).toBe('https://r2.example.com/brands/brand-1/generated/unsplash-z.jpg');
    // Nem chegou a tentar gerar — o gatilho de custo age ANTES da geração.
    expect(mockGenerateContent).not.toHaveBeenCalled();

    usageSpy.mockRestore();
    contextSpy.mockRestore();
  });

  it('gerar foto registra o gasto no billing (recordUsage) — antes esse gasto era invisível', async () => {
    const aiBudget = await import('../../ai/aiBudget.js');
    const spy = vi.spyOn(aiBudget, 'recordUsage').mockResolvedValue(undefined);

    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 1, action: 'generate-photo', generatePrompt: 'produto em uso' },
      ]),
    });
    mockGenerateContent.mockResolvedValue({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }] } }],
      usageMetadata: { totalTokenCount: 500 },
    });
    prismaMock.asset.create.mockResolvedValue({ id: 'a1' });

    const skeleton = skeletonBase([{}, { imageHint: 'foto do produto' }]);
    await resolveSlideImages({ ...baseParams, skeleton });

    expect(spy).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ totalTokenCount: 500 }));
    spy.mockRestore();
  });

  it('teto de IA estourado: pula a geração de foto (não tenta nenhum modelo) em vez de gastar mesmo assim', async () => {
    const aiBudget = await import('../../ai/aiBudget.js');
    const spy = vi.spyOn(aiBudget, 'assertWithinBudget').mockRejectedValue(new Error('teto estourado'));

    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 1, action: 'generate-photo', generatePrompt: 'produto em uso' },
      ]),
    });

    const skeleton = skeletonBase([{}, { imageHint: 'foto do produto' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(result.size).toBe(0);
    expect(mockGenerateContent).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  // generate-svg foi removido: pedir path data a um modelo de TEXTO nunca produziu
  // um asset em produção (0 em 258 slides). Desenho vetorial agora é <svg> inline
  // escrito pelo artista no HTML. Se o modelo ainda escolher a ação antiga, ela
  // simplesmente não existe mais e o slide fica sem imagem — sem segunda chamada.
  it('ignora ação desconhecida do modelo sem disparar segunda chamada', async () => {
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 1, action: 'generate-svg', generatePrompt: 'ícone qualquer' },
      ]),
    });

    const skeleton = skeletonBase([{}, { imageHint: 'ícone' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(result.size).toBe(0);
    expect(generateWithRetry).toHaveBeenCalledTimes(1);
  });

  it('não usa o mesmo asset duas vezes no deck — o segundo slide gera em vez de repetir', async () => {
    // Regressão medida em produção: uma peça de 4 slides saiu com 10 <img> e só 5
    // imagens distintas, o mesmo ícone de brandbook três vezes. O modelo julga
    // cada slide isolado e nunca enxerga que já usou aquele arquivo.
    prismaMock.asset.findMany.mockResolvedValue([
      { url: 'https://cdn.example.com/icon-grafico.svg', name: 'icon-bar-graph-arrow.svg', tags: ['brandbook'] },
    ]);
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 0, action: 'reuse', assetUrl: 'https://cdn.example.com/icon-grafico.svg' },
        { slideIndex: 1, action: 'reuse', assetUrl: 'https://cdn.example.com/icon-grafico.svg' },
      ]),
    });

    const skeleton = skeletonBase([
      { imageHint: 'gráfico de crescimento' },
      { imageHint: 'equipe comemorando resultado' },
    ]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    // O primeiro fica com o asset; o segundo NÃO recebe a mesma URL.
    expect(result.get(0)).toEqual({ imageUrl: 'https://cdn.example.com/icon-grafico.svg' });
    expect(result.get(1)?.imageUrl).not.toBe('https://cdn.example.com/icon-grafico.svg');
    // E a duplicata vira geração a partir do hint, em vez de virar slide vazio.
    expect(mockGenerateContent).toHaveBeenCalled();
  });

  it('asset SVG é convertido antes de ir pro modelo, em vez de derrubar a decisão do deck', async () => {
    // Regressão medida em produção: a decisão é UMA chamada pro deck inteiro, e
    // o Gemini recusa image/svg+xml com 400. Um único SVG na biblioteca fazia
    // "Falha ao decidir plano de imagens" e NENHUM slide recebia imagem.
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      headers: { get: (h: string) => (h === 'content-type' ? 'image/svg+xml' : null) },
      arrayBuffer: async () => new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>').buffer,
    })));
    prismaMock.asset.findMany.mockResolvedValue([
      { url: 'https://cdn.example.com/icon.svg', name: 'icon-checkmark.svg', tags: ['brandbook'] },
    ]);
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([
        { slideIndex: 1, action: 'reuse', assetUrl: 'https://cdn.example.com/icon.svg' },
      ]),
    });

    const skeleton = skeletonBase([{}, { imageHint: 'ícone de confirmação' }]);
    const { resolved: result } = await resolveSlideImages({ ...baseParams, skeleton });

    // A decisão completou e o slide recebeu imagem — antes o deck inteiro ficava vazio.
    expect(result.get(1)).toEqual({ imageUrl: 'https://cdn.example.com/icon.svg' });

    // E o que foi anexado ao modelo NÃO é svg+xml.
    const chamada = (generateWithRetry as ReturnType<typeof vi.fn>).mock.calls[0]![1] as
      | { contents?: Array<{ parts?: Array<{ inlineData?: { mimeType: string } }> }> }
      | undefined;
    const anexos = chamada?.contents?.[0]?.parts?.filter((p) => p.inlineData) ?? [];
    for (const a of anexos) expect(a.inlineData!.mimeType).not.toBe('image/svg+xml');
  });
});

describe('resolveImageCandidateDecisions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const candidates = [
    { slideIndex: 1, hint: 'foto de pessoa no escritório', assetUrl: 'https://cdn.example.com/talvez.png', assetName: 'foto-generica.jpg' },
  ];

  it('"accept": usa o asset da biblioteca já sugerido, sem chamar IA nenhuma', async () => {
    const result = await resolveImageCandidateDecisions(candidates, 'accept', {
      brandName: 'Marca X', width: 1080, height: 1080, brandId: 'brand-1',
    });

    expect(result.get(1)).toEqual({ imageUrl: 'https://cdn.example.com/talvez.png' });
    expect(mockGenerateContent).not.toHaveBeenCalled();
    expect(prismaMock.asset.create).not.toHaveBeenCalled();
  });

  it('"regenerate": ignora o candidato da biblioteca e gera uma foto nova pro slide', async () => {
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({ text: 'aprovado' }); // autoverificação
    mockGenerateContent.mockResolvedValue({
      candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'aGVsbG8=' } }] } }],
    });
    prismaMock.asset.create.mockResolvedValue({ id: 'a1' });

    const result = await resolveImageCandidateDecisions(candidates, 'regenerate', {
      brandName: 'Marca X', width: 1080, height: 1080, brandId: 'brand-1',
    });

    expect(result.get(1)?.imageUrl).toBe('https://r2.example.com/brands/brand-1/generated/gerado.png');
    expect(uploadFileToR2).toHaveBeenCalledTimes(1);
    expect(prismaMock.asset.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ source: 'ai-generated' }) }),
    );
  });

  it('"regenerate" com foto real obrigatória: não gera, não busca no Unsplash e não grava asset', async () => {
    const result = await resolveImageCandidateDecisions(candidates, 'regenerate', {
      brandName: 'Marca X', width: 1080, height: 1080, brandId: 'brand-1', realPhotosOnly: true,
    });

    expect(result.size).toBe(0);
    expect(mockGenerateContent).not.toHaveBeenCalled();
    expect(uploadFileToR2).not.toHaveBeenCalled();
    expect(prismaMock.asset.create).not.toHaveBeenCalled();
  });

  it('"accept" continua funcionando com foto real obrigatória (usa o que já está na biblioteca)', async () => {
    const result = await resolveImageCandidateDecisions(candidates, 'accept', {
      brandName: 'Marca X', width: 1080, height: 1080, brandId: 'brand-1', realPhotosOnly: true,
    });

    expect(result.get(1)).toEqual({ imageUrl: 'https://cdn.example.com/talvez.png' });
  });
});

describe('shouldPreferUnsplashForCost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('retorna true quando o consumo da marca atinge >= 80% da cota diária usando brandSlug', async () => {
    prismaMock.brand.findUnique.mockResolvedValue({
      id: 'brand-uuid-1',
      slug: 'amanda-coelho',
      config: { ignoreAiCostLimit: false },
    });
    const getMock = redis.get as unknown as ReturnType<typeof vi.fn>;
    getMock.mockImplementation(async (key: string) =>
      key.includes(':brand:amanda-coelho')
        ? String(Math.ceil(config.aiBrandDailyTokenBudget * 0.85))
        : '0',
    );

    await expect(shouldPreferUnsplashForCost('amanda-coelho')).resolves.toBe(true);
    expect(prismaMock.brand.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { slug: 'amanda-coelho' } }),
    );
  });

  it('retorna false quando ignoreAiCostLimit está ativado na marca', async () => {
    prismaMock.brand.findUnique.mockResolvedValue({
      id: 'brand-uuid-1',
      slug: 'amanda-coelho',
      config: { ignoreAiCostLimit: true },
    });

    await expect(shouldPreferUnsplashForCost('amanda-coelho')).resolves.toBe(false);
  });
});

// Caso real de 04/12/2026 (deck da Solace, marca Amanda Coelho): o briefing pedia só o ESPAÇO de uma
// foto que entraria depois, e a decisão de reuso pôs o retrato da Amanda na capa da participante.
const SOLACE_HINT = 'Área reservada para foto autorizada de Jaqueline Guerra ou imagem real da marca Solace';

describe('isReservedPhotoAreaHint', () => {
  it.each([
    SOLACE_HINT,
    'Foto autorizada da participante, a inserir manualmente depois',
    'Moldura para receber foto futura da cliente',
    'Espaço para inserir a fotografia do produto real',
    'Imagem real da marca que será inserida pela equipe',
    'placeholder de foto',
  ])('barra: %s', (hint) => {
    expect(isReservedPhotoAreaHint(hint)).toBe(true);
  });

  it.each([
    'Foto da Amanda no palco, com área reservada à direita para o título',
    'Pessoa sorrindo segurando o produto',
    'Foto do produto que depois será lançado',
    'Retrato editorial em preto e branco',
    'Equipe reunida em escritório claro',
  ])('não barra: %s', (hint) => {
    expect(isReservedPhotoAreaHint(hint)).toBe(false);
  });
});

describe('resolveSlideImages — área de foto reservada', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.asset.findMany.mockResolvedValue([
      { url: 'https://cdn.example.com/amanda-retrato.jpg', name: 'Foto real — retrato-sentada-na-banqueta.jpg', tags: ['retrato', 'foto-real'] },
    ]);
    vi.stubGlobal('fetch', vi.fn(async () => fakeImageResponse()));
  });

  it('não procura nem gera imagem para o espaço reservado, mesmo com um retrato na biblioteca', async () => {
    // Se a decisão rodasse, o modelo "acharia" o retrato — foi o que aconteceu em produção.
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([{ slideIndex: 1, action: 'reuse', assetUrl: 'https://cdn.example.com/amanda-retrato.jpg', confidence: 'high' }]),
    });

    const skeleton = skeletonBase([{}, { imageHint: SOLACE_HINT }]);
    const { resolved, pendingCandidates } = await resolveSlideImages({ ...baseParams, skeleton });

    expect(resolved.size).toBe(0);
    expect(pendingCandidates).toEqual([]);
    expect(generateWithRetry).not.toHaveBeenCalled();
    expect(mockGenerateContent).not.toHaveBeenCalled();
    expect(prismaMock.asset.create).not.toHaveBeenCalled();
  });

  it('os outros slides do deck continuam passando pela decisão normalmente', async () => {
    (generateWithRetry as ReturnType<typeof vi.fn>).mockResolvedValue({
      text: JSON.stringify([{ slideIndex: 2, action: 'reuse', assetUrl: 'https://cdn.example.com/amanda-retrato.jpg', confidence: 'high' }]),
    });

    const skeleton = skeletonBase([{}, { imageHint: SOLACE_HINT }, { imageHint: 'Retrato editorial da Amanda Coelho' }]);
    const { resolved } = await resolveSlideImages({ ...baseParams, brandName: 'Amanda Coelho', skeleton });

    expect(resolved.get(2)).toEqual({ imageUrl: 'https://cdn.example.com/amanda-retrato.jpg' });
    expect(resolved.has(1)).toBe(false);
    const prompt = (generateWithRetry as ReturnType<typeof vi.fn>).mock.calls[0]![1].contents[0].parts[0].text as string;
    expect(prompt).toContain('Slide 2');
    expect(prompt).not.toContain('Slide 1:');
    expect(prompt).not.toContain('Jaqueline');
    // A regra de identidade sabe de quem é a marca, para não recusar as fotos da própria dona.
    expect(prompt).toContain('Marca: Amanda Coelho');
    expect(prompt).toContain('PESSOA CERTA OU NADA');
  });
});
