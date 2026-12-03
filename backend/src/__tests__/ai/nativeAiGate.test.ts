import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { prismaMock } from '../helpers/client';
import { runWithAiContext } from '../../ai/aiContext';
import {
  NATIVE_AI_NOT_ACTIVATED,
  assertNativeAiActivated,
  estimateNativeAi,
  estimateNativeAiMany,
  isNativeAiGateOn,
  nativeAiFromHeader,
  toNativeAiFeature,
} from '../../ai/nativeAiGate';
import { assertWithinBudget } from '../../ai/aiBudget';

// A IA nativa (a que o Designer chama por API e paga) nunca roda sozinha: cada uso precisa ser
// ativado pela pessoa, que antes vê a expectativa de gasto. A suíte roda com o portão desligado
// (vitest.config.ts); aqui ele é ligado de propósito.

describe('portão da IA nativa', () => {
  beforeEach(() => {
    vi.stubEnv('NATIVE_AI_REQUIRE_ACTIVATION', '');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('fica ligado por padrão e só desliga com o valor exato "off"', () => {
    expect(isNativeAiGateOn()).toBe(true);
    vi.stubEnv('NATIVE_AI_REQUIRE_ACTIVATION', 'false');
    expect(isNativeAiGateOn()).toBe(true);
    vi.stubEnv('NATIVE_AI_REQUIRE_ACTIVATION', 'off');
    expect(isNativeAiGateOn()).toBe(false);
  });

  it('recusa quando não há contexto nenhum (job ou script que ninguém ativou)', () => {
    expect(() => assertNativeAiActivated()).toThrow();
    try {
      assertNativeAiActivated();
    } catch (e) {
      expect((e as { statusCode?: number }).statusCode).toBe(428);
      expect((e as { code?: string }).code).toBe(NATIVE_AI_NOT_ACTIVATED);
    }
  });

  it('recusa quando a operação existe mas a pessoa não ativou', () => {
    runWithAiContext({ feature: 'chat', nativeAi: false }, () => {
      expect(() => assertNativeAiActivated()).toThrow();
    });
  });

  it('deixa passar só com a ativação explícita', () => {
    runWithAiContext({ feature: 'chat', nativeAi: true }, () => {
      expect(() => assertNativeAiActivated()).not.toThrow();
    });
  });

  it('a ativação vale para o que roda DENTRO da operação e não vaza para fora', () => {
    runWithAiContext({ nativeAi: true }, () => {
      runWithAiContext({ feature: 'pipeline' }, () => {
        expect(() => assertNativeAiActivated()).not.toThrow();
      });
    });
    expect(() => assertNativeAiActivated()).toThrow();
  });

  it('o gargalo do teto de gasto recusa ANTES de consultar qualquer contador', async () => {
    await expect(assertWithinBudget()).rejects.toMatchObject({ statusCode: 428, code: NATIVE_AI_NOT_ACTIVATED });
  });

  it('com o portão desligado, nada é recusado', () => {
    vi.stubEnv('NATIVE_AI_REQUIRE_ACTIVATION', 'off');
    expect(() => assertNativeAiActivated()).not.toThrow();
  });
});

describe('cabeçalho de ativação', () => {
  it('só "on" ativa', () => {
    expect(nativeAiFromHeader('on')).toBe(true);
    expect(nativeAiFromHeader(' ON ')).toBe(true);
    for (const v of ['1', 'true', 'yes', '', undefined, null, ['on'], 1]) {
      expect(nativeAiFromHeader(v)).toBe(false);
    }
  });
});

describe('expectativa de gasto', () => {
  const run = (inputTokens: number) => ({
    startedAt: new Date('2026-12-01T10:00:00Z'),
    finishedAt: new Date('2026-12-01T10:03:00Z'),
    steps: [{ kind: 'MODEL', role: 'artist', model: 'modelo-de-teste', inputTokens, outputTokens: 1000, error: null, metadata: null }],
  });

  beforeEach(() => {
    (prismaMock as unknown as { generationRun: { findMany: ReturnType<typeof vi.fn> } }).generationRun = { findMany: vi.fn() };
  });

  it('tipo desconhecido cai em "outra ação"', () => {
    expect(toNativeAiFeature('pipeline')).toBe('pipeline');
    expect(toNativeAiFeature('qualquer-coisa')).toBe('other');
    expect(toNativeAiFeature(undefined)).toBe('other');
  });

  it('sem histórico suficiente usa o valor de referência e diz que é referência', async () => {
    prismaMock.generationRun.findMany.mockResolvedValue([run(1000)] as never);
    const e = await estimateNativeAi('pipeline');
    expect(e).toMatchObject({ feature: 'pipeline', basis: 'referencia', sample: 0, estimated: true });
    expect(e.usd).toBeGreaterThan(0);
  });

  it('histórico ilegível não impede a estimativa', async () => {
    prismaMock.generationRun.findMany.mockRejectedValue(new Error('banco fora'));
    const e = await estimateNativeAi('chat');
    expect(e.basis).toBe('referencia');
    expect(e.usd).toBeGreaterThan(0);
  });

  it('pede só execuções concluídas do mesmo tipo, as mais recentes', async () => {
    prismaMock.generationRun.findMany.mockResolvedValue([] as never);
    await estimateNativeAi('pipeline');
    expect(prismaMock.generationRun.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { feature: 'pipeline', status: 'COMPLETED' }, orderBy: { startedAt: 'desc' } }),
    );
  });

  it('várias de uma vez, sem repetir o mesmo tipo', async () => {
    prismaMock.generationRun.findMany.mockResolvedValue([] as never);
    const lista = await estimateNativeAiMany(['chat', 'pipeline', 'chat']);
    expect(lista.map((e) => e.feature)).toEqual(['chat', 'pipeline']);
  });
});
