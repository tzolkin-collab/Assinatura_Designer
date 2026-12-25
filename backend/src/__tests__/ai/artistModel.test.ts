import { describe, it, expect } from 'vitest';
import { config } from '../../config';
import {
  artistChoiceForJob,
  artistModelFor,
  buildArtistAdvice,
  isArtistChoiceLocked,
  pieceProfileOf,
  prettyModelName,
  recommendArtistModel,
  toArtistChoice,
  toDesignFormat,
} from '../../ai/artistModel';

// Modelo da arte por peça: o Designer recomenda, a pessoa decide na janela de ativação, e a peça
// não troca de modelo no meio. Pedido do Gustavo em 03/12/2026.

const slides = (n: number) => Array.from({ length: n }, (_, i) => ({ order: i }));

describe('opções de modelo da arte', () => {
  it('só as opções conhecidas passam: a tela nunca escolhe um modelo pelo nome', () => {
    expect(toArtistChoice('padrao')).toBe('padrao');
    expect(toArtistChoice('alternativo')).toBe('alternativo');
    expect(toArtistChoice('gemini-4-carbon')).toBeUndefined();
    expect(toArtistChoice(undefined)).toBeUndefined();
    expect(toArtistChoice(1)).toBeUndefined();
  });

  it('sem opção, o modelo é o padrão', () => {
    expect(artistModelFor(undefined)).toBe(config.models.artist);
    expect(artistModelFor(null)).toBe(config.models.artist);
    expect(artistModelFor('padrao')).toBe(config.models.artist);
    expect(artistModelFor('alternativo')).toBe(config.models.artistAlt);
    expect(config.models.artistAlt).not.toBe(config.models.artist);
  });

  it('formato vindo da tela: só os conhecidos', () => {
    expect(toDesignFormat('single')).toBe('single');
    expect(toDesignFormat('presentation')).toBe('presentation');
    expect(toDesignFormat('ig-single-4x5')).toBeUndefined();
    expect(toDesignFormat(['single'])).toBeUndefined();
  });

  it('o nome que a janela mostra sai do identificador configurado', () => {
    expect(prettyModelName('gemini-3.1-pro-preview')).toBe('Gemini 3.1 Pro');
    expect(prettyModelName('gemini-4-hydrogen')).toBe('Gemini 4 Hydrogen');
    expect(prettyModelName('gemini-3.8-flash')).toBe('Gemini 3.8 Flash');
  });
});

describe('recomendação por peça', () => {
  it('vários slides: o modelo padrão, e o motivo diz quantos e que o outro não foi testado em deck longo', () => {
    const r = recommendArtistModel({ format: 'presentation', slides: 8 });
    expect(r.choice).toBe('padrao');
    expect(r.reason).toContain('8 slides');
    expect(r.reason).toContain('ainda não foi testado em deck longo');
  });

  it('peça de um slide: o alternativo, que no teste custou cerca de metade', () => {
    expect(recommendArtistModel({ format: 'single', slides: 1 }).choice).toBe('alternativo');
    expect(recommendArtistModel({ format: 'single' }).choice).toBe('alternativo');
    expect(recommendArtistModel({ format: 'story' }).choice).toBe('alternativo');
    expect(recommendArtistModel({ format: 'single' }).reason).toContain('metade do custo');
  });

  it('a contagem real de slides vence o formato', () => {
    // Um "post único" que o roteiro abriu em 4 slides é um carrossel, na prática.
    expect(recommendArtistModel({ format: 'single', slides: 4 }).choice).toBe('padrao');
    expect(recommendArtistModel({ format: 'carousel', slides: 1 }).choice).toBe('alternativo');
  });

  it('formato de vários slides sem contagem: padrão', () => {
    for (const format of ['presentation', 'carousel', 'ebook'] as const) {
      expect(recommendArtistModel({ format }).choice).toBe('padrao');
    }
  });

  it('sem saber nada da peça (ou num formato que não diz o tamanho), recomenda o padrão', () => {
    expect(recommendArtistModel({}).choice).toBe('padrao');
    expect(recommendArtistModel({ format: null, slides: null }).choice).toBe('padrao');
    expect(recommendArtistModel({ format: 'reel' }).choice).toBe('padrao');
    expect(recommendArtistModel({ slides: 0 }).choice).toBe('padrao');
  });

  it('o motivo não promete o que não foi medido: nada de "mais forte" nem de economia em deck', () => {
    const deck = recommendArtistModel({ format: 'presentation', slides: 6 }).reason;
    expect(deck).toContain('custaram o mesmo');
    expect(deck).not.toMatch(/mais forte|mais barato|econ[oô]mic/i);
  });
});

describe('a opção de um job de geração', () => {
  it('geração nova usa o que a pessoa deixou marcado', () => {
    expect(artistChoiceForJob({ resume: false, asked: 'alternativo' })).toBe('alternativo');
    expect(artistChoiceForJob({ resume: false, asked: 'padrao', pinned: 'alternativo' })).toBe('padrao');
  });

  it('sem opção recebida, não escolhe nada: o servidor nunca troca de modelo sozinho', () => {
    expect(artistChoiceForJob({ resume: false })).toBeUndefined();
    expect(artistChoiceForJob({ resume: false, pinned: 'alternativo' })).toBeUndefined();
  });

  it('retomada de pausa fica no modelo em que a peça começou, mesmo que a mensagem traga outro', () => {
    expect(artistChoiceForJob({ resume: true, pinned: 'alternativo', asked: 'padrao' })).toBe('alternativo');
    expect(artistChoiceForJob({ resume: true, pinned: 'padrao', asked: 'alternativo' })).toBe('padrao');
  });

  it('retomada de uma peça sem opção gravada aceita a da mensagem', () => {
    expect(artistChoiceForJob({ resume: true, pinned: null, asked: 'alternativo' })).toBe('alternativo');
    expect(artistChoiceForJob({ resume: true })).toBeUndefined();
  });
});

describe('a peça que a conversa vai gerar', () => {
  it('roteiro aguardando aprovação diz o formato e a contagem', () => {
    expect(pieceProfileOf({ pendingPlan: { format: 'presentation', skeleton: slides(7) } })).toEqual({
      format: 'presentation',
      slides: 7,
    });
  });

  it('pausa de amostra de estilo e de imagens também', () => {
    expect(pieceProfileOf({ pendingStyleProof: { format: 'carousel', skeleton: slides(5) } }).slides).toBe(5);
    expect(pieceProfileOf({ pendingImageCandidates: { format: 'single', enrichedSkeleton: slides(1) } }).slides).toBe(1);
  });

  it('sem nada na conversa, vale o formato que a tela informou', () => {
    expect(pieceProfileOf(null, 'story')).toEqual({ format: 'story' });
    expect(pieceProfileOf({}, undefined)).toEqual({ format: null });
  });

  it('o que a conversa sabe vence o que a tela informou', () => {
    expect(pieceProfileOf({ pendingPlan: { format: 'presentation', skeleton: slides(3) } }, 'single').format).toBe('presentation');
  });

  // A barra de formatos volta para "Livre" depois de cada envio: da segunda mensagem em diante a
  // tela não informa formato nenhum, e sem o que a conversa declarou a recomendação fica cega.
  it('sem formato na tela, vale o que a conversa declarou', () => {
    expect(pieceProfileOf({ declaredFormat: 'single' }, null)).toEqual({ format: 'single' });
    expect(pieceProfileOf({ declaredFormat: 'single' }, undefined)).toEqual({ format: 'single' });
  });

  it('formato novo na tela vence o declarado: é uma escolha que a pessoa acabou de fazer', () => {
    expect(pieceProfileOf({ declaredFormat: 'single' }, 'presentation').format).toBe('presentation');
  });

  it('roteiro vence o formato declarado, porque ele também diz quantos slides são', () => {
    expect(pieceProfileOf({ declaredFormat: 'single', pendingPlan: { format: 'carousel', skeleton: slides(4) } })).toEqual({
      format: 'carousel',
      slides: 4,
    });
  });

  it('só trava a opção quando a peça já começou num modelo e está numa pausa de retomada', () => {
    expect(isArtistChoiceLocked({ artistChoice: 'alternativo', pendingStyleProof: { format: 'single', skeleton: slides(1) } })).toBe(true);
    expect(isArtistChoiceLocked({ artistChoice: 'padrao', pendingImageCandidates: { format: 'single', enrichedSkeleton: slides(1) } })).toBe(true);
    // Roteiro ainda não gerou nada: dá para escolher.
    expect(isArtistChoiceLocked({ artistChoice: 'padrao', pendingPlan: { format: 'single', skeleton: slides(1) } })).toBe(false);
    expect(isArtistChoiceLocked({ pendingStyleProof: { format: 'single', skeleton: slides(1) } })).toBe(false);
    expect(isArtistChoiceLocked(null)).toBe(false);
  });
});

describe('o bloco da janela de ativação', () => {
  it('conversa nova abre com a recomendada marcada, e mostra as duas opções pelo nome do modelo', () => {
    const advice = buildArtistAdvice({ formatHint: 'single' });
    expect(advice.recommended).toBe('alternativo');
    expect(advice.selected).toBe('alternativo');
    expect(advice.locked).toBe(false);
    expect(advice.options.map((o) => o.choice)).toEqual(['padrao', 'alternativo']);
    expect(advice.options[0]).toMatchObject({ model: config.models.artist, label: prettyModelName(config.models.artist) });
    expect(advice.options[1]).toMatchObject({ model: config.models.artistAlt, label: prettyModelName(config.models.artistAlt) });
    expect(advice.options.every((o) => o.note.length > 0)).toBe(true);
  });

  it('não traz valor em dinheiro por opção: a medição não sustenta um número', () => {
    const advice = buildArtistAdvice({ formatHint: 'presentation' });
    for (const option of advice.options) {
      expect(Object.keys(option).sort()).toEqual(['choice', 'label', 'model', 'note']);
    }
  });

  it('a opção que a peça já tem continua marcada, mesmo quando a recomendação é outra', () => {
    const advice = buildArtistAdvice({
      session: { artistChoice: 'padrao', pendingPlan: { format: 'single', skeleton: slides(1) } },
    });
    expect(advice.recommended).toBe('alternativo');
    expect(advice.selected).toBe('padrao');
    expect(advice.locked).toBe(false);
  });

  it('numa pausa de retomada a opção vem travada', () => {
    const advice = buildArtistAdvice({
      session: { artistChoice: 'alternativo', pendingStyleProof: { format: 'presentation', skeleton: slides(6) } },
    });
    expect(advice.locked).toBe(true);
    expect(advice.selected).toBe('alternativo');
    expect(advice.recommended).toBe('padrao');
  });

  // O caso visto na conferência de 03/12: a pessoa pede um post 4:5, envia, a barra volta para
  // "Livre" e a janela da mensagem seguinte recomendava o modelo de deck dizendo que não dava para
  // saber o tamanho da peça — na conversa em que a peça já tinha sido descrita.
  it('depois do primeiro envio a recomendação não esquece o formato da conversa', () => {
    const advice = buildArtistAdvice({ session: { declaredFormat: 'single' }, formatHint: null });
    expect(advice.recommended).toBe('alternativo');
    expect(advice.reason).not.toMatch(/não dá para saber o tamanho/i);
    expect(advice.reason).toMatch(/um slide/i);
  });
});
