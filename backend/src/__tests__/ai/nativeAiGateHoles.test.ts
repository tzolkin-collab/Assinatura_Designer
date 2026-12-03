import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import '../helpers/client';
import { runWithAiContext } from '../../ai/aiContext';
import { NATIVE_AI_NOT_ACTIVATED, isNativeAiAllowed } from '../../ai/nativeAiGate';
import { extractProfileFromManual } from '../../brand/profileExtraction';
import { extractBrandInsights, type GeminiExtractionClient } from '../../brand/brandbookExtraction';

// Três chamadas iam direto ao cliente do Gemini, por fora do generateWithRetry, e por isso escapavam
// da ativação da IA nativa e do teto de gasto: o enquadramento de foto, a extração de brandbook e a
// extração da ficha. A suíte roda com o portão desligado; aqui ele é ligado de propósito.

const getGeminiClient = vi.hoisted(() => vi.fn());
vi.mock('../../ai/geminiClient', () => ({ getGeminiClient }));

function clienteQueNaoPodeSerChamado() {
  const generateContent = vi.fn(async () => ({ text: '{}' }));
  const client = { models: { generateContent }, files: { upload: vi.fn(), delete: vi.fn() } } as unknown as GeminiExtractionClient;
  return { client, generateContent };
}

describe('chamadas diretas ao modelo também passam pela ativação', () => {
  beforeEach(() => {
    vi.stubEnv('NATIVE_AI_REQUIRE_ACTIVATION', '');
    getGeminiClient.mockReset();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('isNativeAiAllowed responde sem lançar', () => {
    expect(isNativeAiAllowed()).toBe(false);
    runWithAiContext({ nativeAi: true }, () => expect(isNativeAiAllowed()).toBe(true));
    vi.stubEnv('NATIVE_AI_REQUIRE_ACTIVATION', 'off');
    expect(isNativeAiAllowed()).toBe(true);
  });

  it('extração da ficha: sem ativação recusa com 428 e não chama o modelo', async () => {
    const { client, generateContent } = clienteQueNaoPodeSerChamado();
    await expect(
      extractProfileFromManual({ client, brandName: 'Marca', parts: [], sourceText: 'Manual da marca.' }),
    ).rejects.toMatchObject({ statusCode: 428, code: NATIVE_AI_NOT_ACTIVATED });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('extração de brandbook: sem ativação recusa com 428 e não chama o modelo', async () => {
    const { client, generateContent } = clienteQueNaoPodeSerChamado();
    await expect(
      extractBrandInsights({ client, brandName: 'Marca', parts: [], sharedText: 'Manual da marca.' }),
    ).rejects.toMatchObject({ statusCode: 428, code: NATIVE_AI_NOT_ACTIVATED });
    expect(generateContent).not.toHaveBeenCalled();
  });

  it('enquadramento de foto: sem ativação nem busca o cliente do modelo, e a foto fica sem análise', async () => {
    const { analyzePhoto } = await import('../../design/photoFraming');
    const fetchImage = vi.fn();
    const r = await analyzePhoto('https://cdn.exemplo.com/foto-sem-ativacao.jpg', { fetchImage });
    expect(r).toBeNull();
    expect(fetchImage).not.toHaveBeenCalled();
    expect(getGeminiClient).not.toHaveBeenCalled();
  });
});
