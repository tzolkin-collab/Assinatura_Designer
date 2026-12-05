import { describe, it, expect, vi } from 'vitest';
import { briefForBatch, capBrief, MAX_BRIEF_CHARS, splitBriefByScreen, withScreenBrief } from '../../design/briefScreens';
import { generateHtmlDesignBatched, type GenerateHtmlDesignInput } from '../../design/htmlDesign';

// Briefing no formato da Solace (05/12/2026): parte geral, telas com subtítulos em caixa alta e
// seções gerais depois da última tela.
const tela = (n: number, composicao: string) => `TELA ${n} | TÍTULO ${n}

FUNÇÃO
Função da tela ${n}.

TEXTO NA TELA
Texto ${n}

COMPOSIÇÃO
${composicao}`;

const BRIEF = [
  'Crie uma apresentação editável de 11 telas.',
  'MAPA DE CORES\n\n1. Creme.\n10. Vermelho-vinho.',
  'Na tela 2, preparar uma área para foto.',
  ...Array.from({ length: 11 }, (_, i) =>
    tela(i + 1, i + 1 === 10 ? 'Desenhar uma linha curva contínua com quatro círculos.' : `Composição própria da tela ${i + 1}.`)),
  'CONFERÊNCIA FINAL\n\nVerificar exatamente 11 telas.',
  'ENTREGA\n\nNão publicar automaticamente.',
].join('\n\n');

describe('splitBriefByScreen', () => {
  it('separa as 11 telas e devolve a parte geral sem elas, com as seções finais', () => {
    const { general, screens } = splitBriefByScreen(BRIEF);
    expect([...screens.keys()]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(screens.get(10)).toContain('linha curva');
    expect(screens.get(10)).toContain('COMPOSIÇÃO');
    // A última tela termina antes da seção geral seguinte.
    expect(screens.get(11)).not.toContain('CONFERÊNCIA FINAL');
    expect(general).toContain('MAPA DE CORES');
    expect(general).toContain('CONFERÊNCIA FINAL');
    expect(general).toContain('Não publicar automaticamente.');
    expect(general).not.toContain('TELA 3 |');
    // "Na tela 2, ..." no meio de uma frase não é cabeçalho.
    expect(general).toContain('Na tela 2, preparar');
  });

  it('aceita "Slide N:" e "## Tela N —"', () => {
    const b = 'Geral.\n\nSlide 1: capa\nfundo creme\n\nSlide 2: lista\nduas colunas';
    expect([...splitBriefByScreen(b).screens.keys()]).toEqual([1, 2]);
    const md = '## Tela 1 — Capa\nfundo\n\n## Tela 2 — Fecho\nfaixa';
    expect(splitBriefByScreen(md).screens.get(2)).toContain('faixa');
  });

  it('sem estrutura de telas (ou com uma só): tudo é parte geral', () => {
    expect(splitBriefByScreen('Um deck sobre vendas, 8 slides.').screens.size).toBe(0);
    expect(splitBriefByScreen('TELA 1 | capa\nfundo').screens.size).toBe(0);
    // Números fora de ordem não formam estrutura.
    expect(splitBriefByScreen('Tela 3: a\nx\nTela 1: b\ny').screens.size).toBe(0);
  });

  it('sem subtítulos em caixa alta: a última tela vai até o fim', () => {
    const b = 'Slide 1: capa\nfundo\nSlide 2: fecho\nfaixa\nobservação final';
    expect(splitBriefByScreen(b).screens.get(2)).toContain('observação final');
  });
});

describe('briefForBatch', () => {
  it('o lote das telas 10 e 11 recebe a parte geral e só os blocos delas', () => {
    const p = briefForBatch(BRIEF, [10, 11]);
    expect(p).toContain('MAPA DE CORES');
    expect(p).toContain('linha curva contínua');
    expect(p).toContain('--- SLIDE 11 (tela 11 do briefing) ---');
    expect(p).not.toContain('Composição própria da tela 3.');
    expect(p).toContain('vence o catálogo');
  });

  it('briefing sem telas vai inteiro, sem corte em 6000', () => {
    const longo = `Briefing corrido. ${'detalhe '.repeat(2000)}FIM-DO-BRIEFING`;
    const p = briefForBatch(longo, [1]);
    expect(p).toContain('FIM-DO-BRIEFING');
    expect(p.length).toBeGreaterThan(6000);
  });

  it('teto de sanidade', () => {
    expect(capBrief('x'.repeat(MAX_BRIEF_CHARS + 10)).length).toBe(MAX_BRIEF_CHARS);
  });
});

describe('withScreenBrief', () => {
  it('anexa o bloco da tela à instrução de correção; sem bloco, fica igual', () => {
    expect(withScreenBrief('Corrija a linha.', BRIEF, 10)).toContain('linha curva contínua');
    expect(withScreenBrief('Corrija.', 'sem telas', 3)).toBe('Corrija.');
  });
});

describe('o artista recebe a composição de cada tela do lote', () => {
  it('cada lote leva os blocos das suas telas, mesmo com briefing de 17 mil caracteres', async () => {
    const enchimento = `\n\n${'Contexto da marca. '.repeat(600)}`; // empurra as telas para depois dos 6000 caracteres
    const input: GenerateHtmlDesignInput = {
      prompt: enchimento + BRIEF,
      format: 'presentation',
      width: 1920,
      height: 1080,
      slideCount: 11,
      brand: { name: 'Marca X', colors: ['#111111'], primaryFonts: ['Inter'] },
      skeleton: Array.from({ length: 11 }, (_, i) => ({ title: `T${i + 1}`, goal: 'g', layout_type: 'content-split', order: i + 1 })),
    };
    const prompts: string[] = [];
    const generate = vi.fn(async (_sys: string, user: string) => {
      prompts.push(user);
      const m = user.match(/Gere os slides de (\d+) a (\d+)/);
      const start = m ? parseInt(m[1]!, 10) : 1;
      const end = m ? parseInt(m[2]!, 10) : 1;
      return JSON.stringify({ fonts: ['Inter'], slides: Array.from({ length: end - start + 1 }, (_, i) => ({ html: `<div>${start + i}</div>`, css: '' })) });
    });
    await generateHtmlDesignBatched(generate, input, (raw) => JSON.parse(raw), undefined, { concurrency: 1 });

    const doLote10 = prompts.find((p) => /Gere os slides de \d+ a (10|11)\b/.test(p) && p.includes('--- SLIDE 10'));
    expect(doLote10).toBeDefined();
    expect(doLote10).toContain('linha curva contínua');
    const doLote1 = prompts.find((p) => /Gere os slides de 1 a/.test(p))!;
    expect(doLote1).toContain('Composição própria da tela 1.');
    expect(doLote1).not.toContain('linha curva contínua');
  });
});
