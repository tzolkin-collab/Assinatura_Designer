import { describe, expect, it } from 'vitest';
import { measuredSummary, measuredToDeviations, QA_SCRIPT } from '../../design/measuredQa.js';
import { extractOverflowSlides } from '../../designerBrain/index.js';
import { QA_SCRIPT as MCP_SCRIPT } from '../../mcp/tools/renderSlides.js';

describe('conferência medida no render', () => {
  it('é a mesma régua para o agente externo e para a geração do Designer', () => {
    expect(MCP_SCRIPT).toBe(QA_SCRIPT);
  });

  it('texto cortado e fora do slide viram desvio de estouro, que entra nas pendências', () => {
    const devs = measuredToDeviations([
      { slideIndex: 2, kind: 'texto_cortado', text: 'Título longo', detail: 'o texto passa 40px da caixa que o recorta' },
      { slideIndex: 5, kind: 'fora_do_canvas', text: 'Rodapé', detail: 'texto em x 10..2000' },
    ]);
    expect(devs.map((d) => [d.slideIndex, d.type, d.severity])).toEqual([
      [2, 'overflow', 'major'],
      [5, 'overflow', 'major'],
    ]);
    expect(extractOverflowSlides(devs)).toEqual([3, 6]);
    expect(devs[0]!.description).toContain('medido');
  });

  it('o mesmo problema repetido no slide vira uma linha só, com a contagem', () => {
    const devs = measuredToDeviations([
      { slideIndex: 0, kind: 'letra_pequena', text: 'a', detail: '10px' },
      { slideIndex: 0, kind: 'letra_pequena', text: 'b', detail: '11px' },
      { slideIndex: 0, kind: 'letra_pequena', text: 'c', detail: '12px' },
    ]);
    expect(devs).toHaveLength(1);
    expect(devs[0]!.severity).toBe('minor');
    expect(devs[0]!.description).toContain('e mais 2 no mesmo slide');
  });

  it('texto encostando em texto é ponto menor (pode ser decoração) e não conta como estouro', () => {
    const devs = measuredToDeviations([{ slideIndex: 1, kind: 'texto_sobreposto', text: 'a × b', detail: '10x10px em comum' }]);
    expect(devs[0]).toMatchObject({ type: 'visual', severity: 'minor' });
    expect(extractOverflowSlides(devs)).toEqual([]);
  });

  it('tipo desconhecido é ignorado e o resumo some quando não há nada', () => {
    expect(measuredToDeviations([{ slideIndex: 0, kind: 'outro', text: '', detail: '' }])).toEqual([]);
    expect(measuredSummary([])).toBe('');
    expect(
      measuredSummary(measuredToDeviations([{ slideIndex: 3, kind: 'texto_cortado', text: 't', detail: 'd' }])),
    ).toContain('no slide 4');
  });
});
