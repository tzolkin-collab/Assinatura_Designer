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

describe('campos do briefing, enxugados do modelo dela (§12)', () => {
  it('cada tipo de peça tem um campo por decisão que muda a arte', () => {
    expect(DETAIL_FIELDS.presentation.map((f) => f.label)).toEqual([
      'Objetivo', 'Número total de slides', 'Fotos e elementos',
    ]);
    expect(DETAIL_FIELDS.image.map((f) => f.label)).toEqual([
      'Objetivo', 'Fotos e elementos', 'Elementos proibidos',
    ]);
    expect(DETAIL_FIELDS.ebook.map((f) => f.label)).toEqual([
      'Objetivo', 'Estrutura / capítulos', 'Fotos e elementos',
    ]);
  });

  // Público, ocasião, quem apresenta, ritmo por slide e trechos de destaque saíram do formulário em
  // 04/12/2026: vão nas observações, que já eram contexto. Chave antiga preenchida não chega ao modelo.
  it('o que saiu do formulário não vira linha de contexto por conta própria', () => {
    const out = composeBriefing('', {
      ...EMPTY_BRIEFING,
      approved: 'Slide 1: Bem-vindas',
      details: { publico: 'Lojistas', ritmo: 'Slide 1: impacto', quemApresenta: 'Gabriela' },
    }, 'presentation');
    expect(out).toBe('[APROVADO]\nSlide 1: Bem-vindas');
  });

  it('objetivo e elementos viram contexto: orientam e nunca são texto da arte', () => {
    const out = composeBriefing('', {
      ...EMPTY_BRIEFING,
      approved: 'Slide 1: Bem-vindas',
      context: 'Slide 1: impacto\nSlide 2: respiro',
      details: { objetivo: 'Abrir o evento', totalSlides: '12' },
    }, 'presentation');
    expect(out).toBe(
      '[APROVADO]\nSlide 1: Bem-vindas\n\n[CONTEXTO]\nOBJETIVO: Abrir o evento\nNÚMERO TOTAL DE SLIDES: 12\nSlide 1: impacto\nSlide 2: respiro',
    );
  });

  it('elemento proibido vai como orientação: a IA precisa conhecer a proibição', () => {
    const out = composeBriefing('', {
      ...EMPTY_BRIEFING,
      approved: 'Vagas abertas',
      details: { proibidos: 'preço' },
    }, 'image');
    expect(out).toBe(
      '[APROVADO]\nVagas abertas\n\n[CONTEXTO]\nELEMENTOS PROIBIDOS (não usar na peça): preço',
    );
  });

  it('campo de outro tipo de peça não vaza, e marca digitada num campo curto não muda o status', () => {
    const b = { ...EMPTY_BRIEFING, details: { proibidos: 'preço', objetivo: '[APROVADO] vender' } };
    const out = composeBriefing('faça', b, 'ebook');
    expect(out).toBe('[APOIO]\nfaça\n\n[CONTEXTO]\nOBJETIVO: (APROVADO) vender');
  });

  it('conta os campos do tipo e escolhe o tipo pelo formato', () => {
    expect(totalFields('presentation')).toBe(6);
    expect(totalFields('image')).toBe(6);
    expect(totalFields('ebook')).toBe(6);
    expect(filledFields({ ...EMPTY_BRIEFING, approved: 'x', details: { objetivo: 'y', ritmo: 'z' } }, 'presentation')).toBe(2);
    expect(briefingModeForPreset('ebook-a4')).toBe('ebook');
    expect(briefingModeForPreset('ig-story-9x16')).toBe('image');
    expect(briefingModeForPreset('auto')).toBe('presentation');
  });
});
