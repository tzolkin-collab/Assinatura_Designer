import { describe, expect, it } from 'vitest';
import { computeFinalGate, findTextConflicts, formatTextConflict, parseCopyBlocks } from '../../designerBrain/index.js';

const V1 = 'A consultoria começa com um diagnóstico de imagem e termina com um guia de estilo pessoal.';
const V2 = 'A consultoria começa com um diagnóstico de imagem e termina com um plano de estilo pessoal.';
const OUTRO = 'Cada encontro dura noventa minutos e acontece no ateliê, com hora marcada e sem pressa.';

describe('conflito entre versões do texto (§2)', () => {
  it('duas versões do mesmo trecho viram conflito, com os dois trechos citados', () => {
    const copy = parseCopyBlocks(`[APROVADO]\n${V1}\n[APROVADO]\n${OUTRO}\n[APROVADO]\n${V2}`);
    expect(copy.conflicts).toHaveLength(1);
    expect(copy.conflicts[0]).toMatchObject({ first: 1, second: 3 });
    const frase = formatTextConflict(copy.conflicts[0]!);
    expect(frase).toContain('guia de estilo');
    expect(frase).toContain('plano de estilo');
  });

  it('aprovado contra em revisão do mesmo trecho também é conflito', () => {
    const copy = parseCopyBlocks(`[APROVADO]\n${V1}\n[EM REVISÃO]\n${V2}`);
    expect(copy.conflicts).toHaveLength(1);
  });

  it('texto idêntico repetido, trecho curto e trechos diferentes não são conflito', () => {
    expect(parseCopyBlocks(`[APROVADO]\n${V1}\n[APROVADO]\n${V1}`).conflicts).toEqual([]);
    expect(parseCopyBlocks('[APROVADO]\nAmanda Coelho\n[APROVADO]\nAmanda Coelho Estilo').conflicts).toEqual([]);
    expect(parseCopyBlocks(`[APROVADO]\n${V1}\n[APROVADO]\n${OUTRO}`).conflicts).toEqual([]);
  });

  it('bloco que não vira texto da peça não entra na comparação', () => {
    const copy = parseCopyBlocks(`[APROVADO]\n${V1}\n[CONTEXTO]\n${V2}\n[INTERNO]\n${V2}`);
    expect(copy.conflicts).toEqual([]);
  });

  it('sem marcas não há conflito e o texto segue intacto', () => {
    const texto = `${V1}\n\n${V2}`;
    const copy = parseCopyBlocks(texto);
    expect(copy.conflicts).toEqual([]);
    expect(copy.copyForSlides).toBe(texto);
    expect(findTextConflicts(copy.blocks)).toEqual([]);
  });

  it('o conflito impede a peça de ser chamada de final', () => {
    const copy = parseCopyBlocks(`[APROVADO]\n${V1}\n[APROVADO]\n${V2}`);
    const gate = computeFinalGate({
      hasInReview: false,
      generatedCount: 3,
      textConflicts: copy.conflicts.map(formatTextConflict),
    });
    expect(gate.blocking).toHaveLength(1);
    expect(gate.blocking[0]).toContain('duas versões');
  });
});
