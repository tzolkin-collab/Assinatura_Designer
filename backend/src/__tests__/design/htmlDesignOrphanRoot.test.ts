import { describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  buildSlideDocument,
  generateHtmlDesignBatched,
  repairOrphanRootContainer,
  type GenerateHtmlDesignInput,
  type HtmlDesignSlide,
} from '../../design/htmlDesign';
import { CAPA_COM_ROOT_ORFAO, COR_HERDADA_DO_ROOT_ORFAO, LISTA_COM_ROOT_ORFAO } from './fixtures/orphanRootSlides';

// Fundo que o .slide-root recebe quando o documento do slide é montado (o que o raster pinta).
const rootBackground = (slide: HtmlDesignSlide): string => {
  const dom = new JSDOM(buildSlideDocument(slide, ['Inter'], 1920, 1080));
  const root = dom.window.document.querySelector('.slide-root')!;
  return dom.window.getComputedStyle(root).backgroundColor;
};

describe('contêiner do slide estilizado sem elemento no HTML', () => {
  it('o defeito: sem reparo, o fundo do contêiner não chega ao slide', () => {
    expect(rootBackground(LISTA_COM_ROOT_ORFAO)).not.toBe('rgb(244, 239, 230)');
  });

  it('com UM contêiner sem elemento, o CSS dele passa a valer para o .slide-root', () => {
    const r = repairOrphanRootContainer(LISTA_COM_ROOT_ORFAO);
    expect(r.renamed).toBe('s2-root');
    expect(r.orphans).toEqual(['s2-root']);
    expect(r.slide.css).toMatch(/^\.slide-root \{ background-color: #F4EFE6;/);
    expect(r.slide.css).not.toContain('s2-root');
    expect(r.slide.html).toBe(LISTA_COM_ROOT_ORFAO.html);
    expect(rootBackground(r.slide)).toBe('rgb(244, 239, 230)');
  });

  it('troca o nome em todos os seletores, inclusive como ancestral', () => {
    const r = repairOrphanRootContainer(COR_HERDADA_DO_ROOT_ORFAO);
    expect(r.renamed).toBe('s3-root');
    expect(r.slide.css).toContain('.slide-root { background: #101820; color: #F5F2EB;');
    expect(r.slide.css).toContain('.slide-root .s3-wrap {');
    expect(r.slide.css).not.toContain('s3-root');
  });

  it('a capa ganha fundo e respiro', () => {
    const r = repairOrphanRootContainer(CAPA_COM_ROOT_ORFAO);
    expect(r.renamed).toBe('s1-root');
    expect(r.slide.css).toContain('.slide-root { background-color: #E9E4DC; display: flex; flex-direction: column;');
  });

  it('contêiner que existe no HTML não é mexido', () => {
    const slide = {
      html: `<div class="s2-root">${LISTA_COM_ROOT_ORFAO.html}</div>`,
      css: LISTA_COM_ROOT_ORFAO.css,
    };
    const r = repairOrphanRootContainer(slide);
    expect(r).toEqual({ slide, orphans: [], renamed: null });
  });

  it('regra no próprio .slide-root não conta como órfã', () => {
    const slide = { html: '<h1 class="s1-title">Oi</h1>', css: '.slide-root { background: #000; } .s1-title { color: #fff; }' };
    expect(repairOrphanRootContainer(slide)).toEqual({ slide, orphans: [], renamed: null });
  });

  it('com mais de um contêiner sem elemento não adivinha: fica como veio e informa os dois', () => {
    const slide = { html: '<h1 class="s1-title">Oi</h1>', css: '.s1-root { background: #000; } .s2-root { background: #fff; }' };
    const r = repairOrphanRootContainer(slide);
    expect(r.renamed).toBeNull();
    expect(r.orphans.sort()).toEqual(['s1-root', 's2-root']);
    expect(r.slide).toBe(slide);
  });

  it('comentário, texto entre aspas, url() e nome que só começa com "root" não contam', () => {
    const slide = {
      html: '<div class="s1-bg"><p class="s1-text">Oi</p></div>',
      css:
        "/* .s9-root { background: red; } */ .s1-bg { background: url(https://exemplo.test/fundo.root) center; } " +
        ".s1-text::before { content: '.s8-root'; } .s1-rooted { color: red; } .s1-text { font-size: 1.5rem; }",
    };
    expect(repairOrphanRootContainer(slide)).toEqual({ slide, orphans: [], renamed: null });
  });

  it('a classe tem de existir com o nome exato no HTML', () => {
    const r = repairOrphanRootContainer({ html: '<div class="s2-root-inner">Oi</div>', css: '.s2-root { padding: 80px; }' });
    expect(r.renamed).toBe('s2-root');
    expect(r.slide.css).toBe('.slide-root { padding: 80px; }');
  });

  it('slide sem CSS passa direto', () => {
    const slide = { html: '<p>Oi</p>' };
    expect(repairOrphanRootContainer(slide)).toEqual({ slide, orphans: [], renamed: null });
  });
});

describe('geração em lote repara o slide antes de emitir', () => {
  const input: GenerateHtmlDesignInput = {
    prompt: 'Deck de teste',
    format: 'presentation',
    width: 1920,
    height: 1080,
    slideCount: 4,
    brand: { name: 'Estúdio Exemplo', colors: ['#0B0B0B'], primaryFonts: ['Inter'] },
  };
  const limpo = { html: '<div class="s4-canvas"><h2 class="s4-title">Fale com a gente</h2></div>', css: '.s4-canvas { background: #fff; } .s4-title { color: #111; }' };

  it('o deck salvo e cada slide emitido já trazem o CSS no .slide-root', async () => {
    const generateText = vi.fn(async (_sys: string, user: string) => {
      const primeiro = /Gere os slides de 1 a/.test(user);
      return JSON.stringify({
        fonts: ['Inter'],
        slides: primeiro ? [CAPA_COM_ROOT_ORFAO, LISTA_COM_ROOT_ORFAO, COR_HERDADA_DO_ROOT_ORFAO] : [limpo],
      });
    });
    const emitidos: HtmlDesignSlide[] = [];
    const deck = await generateHtmlDesignBatched(generateText, input, (raw) => JSON.parse(raw), (partial, index) => {
      emitidos[index] = partial.slides[index]!;
    });

    expect(generateText).toHaveBeenCalledTimes(2);
    expect(deck.slides).toHaveLength(4);
    for (const [i, slide] of deck.slides.slice(0, 3).entries()) {
      expect(slide.css).toContain('.slide-root {');
      expect(slide.css).not.toMatch(/\.s\d-root/);
      expect(emitidos[i]).toEqual(slide);
    }
    expect(deck.slides[3]).toEqual(limpo);
  });
});
