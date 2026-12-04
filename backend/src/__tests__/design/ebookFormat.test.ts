import { describe, expect, it } from 'vitest';
import {
  A4_MM,
  EBOOK_A4_CANVAS,
  isInstagramFormat,
  isPrintFormat,
  resolveCanvasSize,
  resolvePostType,
} from '../../design/canvasSize.js';
import { ebookFormatRules, validateHtmlDesign } from '../../design/htmlDesign.js';
import { parseDispatchTag } from '../../studio/dispatchTag.js';
import { buildPipelineBrainContext } from '../../designerBrain/pipelineContext.js';
import { MODE_EBOOK_A4_PROMPT, MODE_PRESENTATION_PROMPT } from '../../designerBrain/prompts.js';

describe('e-book A4 (briefing da Gabriela, §7.3)', () => {
  it('o canvas tem a proporção exata do A4 e ignora a proporção pedida', () => {
    const c = resolveCanvasSize('ebook', '1:1');
    expect(c).toEqual({ width: 1240, height: 1754 });
    expect(c).toEqual({ ...EBOOK_A4_CANVAS });
    // 210 x 297 mm: a diferença para o canvas é menor que meio pixel.
    expect(Math.abs(c.width * (A4_MM.height / A4_MM.width) - c.height)).toBeLessThan(0.5);
  });

  it('é documento de várias páginas (mesmo tipo da apresentação), fora das regras de Instagram', () => {
    expect(resolvePostType('ebook')).toBe('PRESENTATION');
    expect(isInstagramFormat('ebook')).toBe(false);
    expect(isPrintFormat('ebook')).toBe(true);
    expect(isPrintFormat('presentation')).toBe(false);
    expect(isPrintFormat(undefined)).toBe(false);
  });

  it('o orquestrador dispara com [DISPATCH:ebook], com ou sem preferência de imagem', () => {
    expect(parseDispatchTag('Vou montar. [DISPATCH:ebook]')?.format).toBe('ebook');
    const comImagem = parseDispatchTag('[DISPATCH:ebook:unsplash]');
    expect(comImagem?.format).toBe('ebook');
    expect(comImagem?.imagePreference).toBe('unsplash');
    expect(parseDispatchTag('[DISPATCH:ebook:a3]')).toBeNull();
  });

  it('as regras de página dão margem em milímetros e corpo em pontos, calculados do canvas', () => {
    const regras = ebookFormatRules(1240, 1754);
    expect(regras).toContain('A4 VERTICAL');
    expect(regras).toContain('PREVALECE');
    // 18 mm de margem em 1240 px de largura = 106 px
    expect(regras).toContain('106px (18 mm)');
    // corpo de 10,5 a 12 pt = 22 a 25 px
    expect(regras).toContain('entre 22px e 25px');
    expect(regras).toContain('NÃO use data-motion');
    expect(regras).not.toContain('Instagram');
  });

  it('a peça guarda o formato, e não ganha movimento por padrão', () => {
    const d = validateHtmlDesign(
      { slides: [{ html: '<h1>Capa</h1>' }, { html: '<p>Página 2</p>' }], fonts: ['Inter'] },
      { width: 1240, height: 1754, format: 'ebook' },
    );
    expect(d.format).toBe('ebook');
    expect(d.width).toBe(1240);
    expect(d.height).toBe(1754);
    expect(d.slides).toHaveLength(2);
    expect(d.motion).toBeUndefined();
  });

  it('o cérebro ativa o modo e-book literal dela, e não o de apresentação', () => {
    const base = {
      brand: { slug: 'marca-de-teste-ebook', name: 'Marca de teste', agentPrompt: null },
      fallbackMemory: 'Marca de teste: paleta preta e branca, fonte Inter.',
    } as unknown as Parameters<typeof buildPipelineBrainContext>[0];
    const ebook = buildPipelineBrainContext({ ...base, format: 'ebook' });
    expect(ebook.brandContext).toContain(MODE_EBOOK_A4_PROMPT.split('\n')[0]!);
    expect(ebook.brandContext).not.toContain(MODE_PRESENTATION_PROMPT.split('\n')[0]!);
    expect(ebook.pending.join(' ')).not.toContain('Proporção da imagem avulsa');
  });
});
