import { describe, it, expect, vi } from 'vitest';
import { confirmNativeAi, formatNativeAiCost, nativeAiFeatureOf, registerNativeAiAsk } from './nativeAi';

// A IA nativa só roda quando a pessoa ativa, depois de ver a expectativa de gasto.

describe('confirmNativeAi', () => {
  it('sem janela montada a resposta é não: na dúvida, não gasta', async () => {
    expect(await confirmNativeAi(['chat'])).toBe(false);
  });

  it('pergunta à janela registrada e devolve a resposta dela', async () => {
    const ask = vi.fn().mockResolvedValue(true);
    const limpar = registerNativeAiAsk(ask);
    expect(await confirmNativeAi(['chat', 'pipeline'])).toBe(true);
    expect(ask).toHaveBeenCalledWith(['chat', 'pipeline']);
    limpar();
    expect(await confirmNativeAi(['chat'])).toBe(false);
  });

  it('a limpeza de uma janela antiga não derruba a nova', async () => {
    const limparAntiga = registerNativeAiAsk(vi.fn().mockResolvedValue(false));
    const limparNova = registerNativeAiAsk(vi.fn().mockResolvedValue(true));
    limparAntiga();
    expect(await confirmNativeAi(['other'])).toBe(true);
    limparNova();
  });
});

describe('nativeAiFeatureOf', () => {
  it('reconhece o tipo de uso pelo endereço, ignorando a query', () => {
    expect(nativeAiFeatureOf('/posts/abc/slides/2/edit?x=1')).toBe('edit-slide');
    expect(nativeAiFeatureOf('/brands/amanda/profile/import')).toBe('brand-import');
    expect(nativeAiFeatureOf('/ai/amanda/extract-from-logo')).toBe('brand-import');
    expect(nativeAiFeatureOf('/fabrica/sessions')).toBe('chat');
    expect(nativeAiFeatureOf('/brands/amanda/assets')).toBe('other');
  });
});

describe('formatNativeAiCost', () => {
  it('mostra em reais quando há câmbio e em dólar quando não há', () => {
    expect(formatNativeAiCost({ usd: 0.4, brl: 2.3 })).toBe('R$ 2,30');
    expect(formatNativeAiCost({ usd: 0.4, brl: null })).toBe('US$ 0,40');
  });

  it('valor abaixo de um centavo não vira "0,00"', () => {
    expect(formatNativeAiCost({ usd: 0.004, brl: null })).toBe('menos de US$ 0,01');
  });
});
