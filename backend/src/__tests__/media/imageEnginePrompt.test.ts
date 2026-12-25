import { describe, expect, it } from 'vitest';
import { NANO_BANANA_BASE_PROMPT } from '../../designerBrain/prompts.js';
import { buildImageEnginePrompt } from '../../media/imageResolver.js';

describe('prompt do motor de imagem (Cérebro de IA §6.1)', () => {
  it('o prompt-base dela vai inteiro e antes da instrução específica', () => {
    const out = buildImageEnginePrompt('mesa de trabalho com caderno', 'Marca X', '4:5');
    expect(out.startsWith(NANO_BANANA_BASE_PROMPT)).toBe(true);
    const iBase = out.indexOf(NANO_BANANA_BASE_PROMPT);
    const iCena = out.indexOf('CENA: mesa de trabalho com caderno');
    expect(iCena).toBeGreaterThan(iBase + NANO_BANANA_BASE_PROMPT.length - 1);
    expect(out).toContain('MARCA: Marca X');
    expect(out).toContain('proporção 4:5');
  });
});
