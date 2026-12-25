import { describe, it, expect, vi } from 'vitest';
import {
  artistChoiceOf,
  confirmNativeAi,
  confirmNativeAiForConversation,
  formatNativeAiCost,
  nativeAiEstimateQuery,
  nativeAiFeatureOf,
  registerNativeAiAsk,
} from './nativeAi';

// A IA nativa só roda quando a pessoa ativa, depois de ver a expectativa de gasto.

describe('confirmNativeAi', () => {
  it('sem janela montada a resposta é não: na dúvida, não gasta', async () => {
    expect(await confirmNativeAi(['chat'])).toBe(false);
  });

  it('pergunta à janela registrada e devolve a resposta dela', async () => {
    const ask = vi.fn().mockResolvedValue({ ok: true });
    const limpar = registerNativeAiAsk(ask);
    expect(await confirmNativeAi(['chat', 'pipeline'])).toBe(true);
    expect(ask).toHaveBeenCalledWith(['chat', 'pipeline']);
    limpar();
    expect(await confirmNativeAi(['chat'])).toBe(false);
  });

  it('a limpeza de uma janela antiga não derruba a nova', async () => {
    const limparAntiga = registerNativeAiAsk(vi.fn().mockResolvedValue({ ok: false }));
    const limparNova = registerNativeAiAsk(vi.fn().mockResolvedValue({ ok: true }));
    limparAntiga();
    expect(await confirmNativeAi(['other'])).toBe(true);
    limparNova();
  });

  it('quem não manda a peça não recebe opção de modelo, mesmo que a janela devolva uma', async () => {
    const limpar = registerNativeAiAsk(vi.fn().mockResolvedValue({ ok: true, artistChoice: 'alternativo' }));
    expect(await confirmNativeAi(['pipeline'])).toBe(true);
    limpar();
  });
});

// Na conversa da Fábrica a janela abre uma vez por conversa e diz isso; com a peça, mostra também
// as opções de modelo da arte e devolve a marcada.
describe('confirmNativeAiForConversation', () => {
  it('sem janela montada a resposta é não, e sem modelo', async () => {
    expect(await confirmNativeAiForConversation(['chat', 'pipeline'], { sessionId: 's-1' })).toEqual({ ok: false });
  });

  it('pede a pergunta da conversa, com a peça, e devolve o sim com a opção marcada', async () => {
    const ask = vi.fn().mockResolvedValue({ ok: true, artistChoice: 'alternativo' });
    const limpar = registerNativeAiAsk(ask);
    const piece = { sessionId: 's-1', format: 'single' };
    expect(await confirmNativeAiForConversation(['chat', 'pipeline'], piece)).toEqual({ ok: true, artistChoice: 'alternativo' });
    expect(ask).toHaveBeenCalledWith(['chat', 'pipeline'], piece, 'conversa');
    limpar();
  });

  it('a recusa da peça pergunta pela conversa sem mandar peça: sem opções de modelo', async () => {
    const ask = vi.fn().mockResolvedValue({ ok: true });
    const limpar = registerNativeAiAsk(ask);
    await confirmNativeAiForConversation(['pipeline']);
    expect(ask).toHaveBeenCalledWith(['pipeline'], undefined, 'conversa');
    limpar();
  });
});

describe('artistChoiceOf', () => {
  it('só vira campo da mensagem quando a janela mostrou opções', () => {
    expect(artistChoiceOf({ ok: true, artistChoice: 'padrao' })).toEqual({ artistChoice: 'padrao' });
    expect(artistChoiceOf({ ok: true })).toEqual({});
    // Espalhado na mensagem, não cria a chave: o servidor usa o modelo de sempre.
    expect({ nativeAi: true, ...artistChoiceOf({ ok: true }) }).toEqual({ nativeAi: true });
  });
});

describe('nativeAiEstimateQuery', () => {
  it('sem peça, só os tipos de uso', () => {
    expect(nativeAiEstimateQuery(['chat', 'pipeline'])).toBe('features=chat%2Cpipeline');
  });

  it('a conversa e o formato entram só quando existem', () => {
    expect(nativeAiEstimateQuery(['pipeline'], { sessionId: 's-1', format: 'story' })).toBe(
      'features=pipeline&sessionId=s-1&format=story',
    );
    expect(nativeAiEstimateQuery(['pipeline'], { sessionId: null, format: null })).toBe('features=pipeline');
    expect(nativeAiEstimateQuery(['pipeline'], { sessionId: 's-1' })).toBe('features=pipeline&sessionId=s-1');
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
