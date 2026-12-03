import { describe, expect, it } from 'vitest';
import { briefingModeForPreset, composeBriefing, DETAIL_FIELDS, EMPTY_BRIEFING, filledFields, isBriefingEmpty, totalFields } from './briefing';

describe('composeBriefing', () => {
  it('sem briefing devolve a mensagem intacta', () => {
    expect(composeBriefing('faça 5 slides', EMPTY_BRIEFING)).toBe('faça 5 slides');
    expect(isBriefingEmpty(EMPTY_BRIEFING)).toBe(true);
  });

  it('cada campo vira o bloco do seu status; a mensagem do chat vira apoio', () => {
    const out = composeBriefing('faça 5 slides', {
      approved: 'Slide 1: Varejo+',
      context: 'Roteiro de fala do evento',
      internal: 'Não citar o concorrente',
    });
    expect(out).toBe(
      '[APOIO]\nfaça 5 slides\n\n[APROVADO]\nSlide 1: Varejo+\n\n[CONTEXTO]\nRoteiro de fala do evento\n\n[INTERNO]\nNão citar o concorrente',
    );
  });

  it('campos vazios não geram bloco', () => {
    const out = composeBriefing('', { approved: 'Só o texto', context: '', internal: '  ' });
    expect(out).toBe('[APROVADO]\nSó o texto');
  });

  it('uma marca digitada dentro de um campo não muda o status do bloco', () => {
    const out = composeBriefing('', { approved: '[INTERNO] segredo\nlinha dois', context: '', internal: '' });
    expect(out).toBe('[APROVADO]\n(INTERNO) segredo\nlinha dois');
  });

  it('conta os campos preenchidos', () => {
    expect(filledFields({ approved: 'a', context: ' ', internal: 'c' })).toBe(2);
  });
});

describe('campos do modelo de briefing (§12)', () => {
  it('cada tipo de peça tem os campos do modelo dela', () => {
    expect(DETAIL_FIELDS.presentation.map((f) => f.label)).toEqual([
      'Objetivo', 'Público', 'Ocasião', 'Quem apresenta', 'Número total de slides',
      'Fotos reais disponíveis', 'Logos / QR / gráficos / prints', 'Observações de ritmo / destaque',
    ]);
    expect(DETAIL_FIELDS.image.map((f) => f.label)).toEqual([
      'Objetivo', 'Canal / uso', 'Foto real', 'Logo / elementos obrigatórios', 'Elementos proibidos', 'CTA, se houver',
    ]);
    expect(DETAIL_FIELDS.ebook.map((f) => f.label)).toEqual([
      'Objetivo', 'Público', 'Estrutura / capítulos', 'Trechos de destaque', 'Fotos reais disponíveis',
      'Tabelas / dados / QR / links', 'Elementos obrigatórios',
    ]);
  });

  it('objetivo, público e ritmo viram contexto: orientam e nunca são texto da arte', () => {
    const out = composeBriefing('', {
      ...EMPTY_BRIEFING,
      approved: 'Slide 1: Bem-vindas',
      details: { objetivo: 'Abrir o evento', ritmo: 'Slide 1: impacto\nSlide 2: respiro' },
    }, 'presentation');
    expect(out).toBe(
      '[APROVADO]\nSlide 1: Bem-vindas\n\n[CONTEXTO]\nOBJETIVO: Abrir o evento\nOBSERVAÇÕES DE RITMO / DESTAQUE:\nSlide 1: impacto\nSlide 2: respiro',
    );
  });

  it('a chamada para ação é texto da peça; elemento proibido vai como orientação', () => {
    const out = composeBriefing('', {
      ...EMPTY_BRIEFING,
      approved: 'Vagas abertas',
      details: { cta: 'Inscreva-se', proibidos: 'preço' },
    }, 'image');
    expect(out).toBe(
      '[APROVADO]\nVagas abertas\n\nInscreva-se\n\n[CONTEXTO]\nELEMENTOS PROIBIDOS (não usar na peça): preço',
    );
  });

  it('campo de outro tipo de peça não vaza, e marca digitada num campo curto não muda o status', () => {
    const b = { ...EMPTY_BRIEFING, details: { cta: 'Compre', objetivo: '[APROVADO] vender' } };
    const out = composeBriefing('faça', b, 'ebook');
    expect(out).toBe('[APOIO]\nfaça\n\n[CONTEXTO]\nOBJETIVO: (APROVADO) vender');
  });

  it('conta os campos do tipo e escolhe o tipo pelo formato', () => {
    expect(totalFields('presentation')).toBe(11);
    expect(filledFields({ ...EMPTY_BRIEFING, approved: 'x', details: { objetivo: 'y', cta: 'z' } }, 'presentation')).toBe(2);
    expect(briefingModeForPreset('ebook-a4')).toBe('ebook');
    expect(briefingModeForPreset('ig-story-9x16')).toBe('image');
    expect(briefingModeForPreset('auto')).toBe('presentation');
  });
});
