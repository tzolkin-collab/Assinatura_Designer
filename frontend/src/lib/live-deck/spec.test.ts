import { describe, expect, it } from 'vitest';
import { normalizeLiveDeck, normalizeStep, sanitizeLiveCss } from './spec';
import { buildLiveDeckDocument, jsonForScript } from './document';

describe('normalizeLiveDeck', () => {
  it('sem roteiro utilizável devolve null (a peça segue no player comum)', () => {
    expect(normalizeLiveDeck(undefined, 3)).toBeNull();
    expect(normalizeLiveDeck({ slides: [] }, 3)).toBeNull();
    expect(normalizeLiveDeck({ slides: [{ css: 'a{}' }] }, 3)).toBeNull();
    expect(normalizeLiveDeck({ slides: [{ enter: [{ fx: 'lines', target: 'h1' }] }] }, 0)).toBeNull();
  });

  it('alinha ao número de slides: falta vira slide sem movimento, sobra é descartada', () => {
    const live = normalizeLiveDeck({ slides: [{ enter: [{ fx: 'fade', target: 'p' }] }, null, {}, { enter: [] }] }, 2)!;
    expect(live.slides).toHaveLength(2);
    expect(live.slides[1]).toEqual({});
  });

  it('efeito desconhecido, seletor vazio e campo de easing somem', () => {
    const live = normalizeLiveDeck(
      {
        slides: [
          {
            enter: [
              { fx: 'explode', target: 'h1' },
              { fx: 'rise', target: '   ' },
              { fx: 'rise', target: '.t', ease: 'bounce.out', duration: 9, onComplete: 'alert(1)' },
            ],
          },
        ],
      },
      1,
    )!;
    expect(live.slides[0].enter).toEqual([{ fx: 'rise', target: '.t' }]);
  });

  it('números saem do intervalo e voltam ao limite', () => {
    expect(normalizeStep({ fx: 'rise', target: 'p', at: -3, dur: 99, amount: 9999 })).toEqual({
      fx: 'rise', target: 'p', at: 0, dur: 4, amount: 400,
    });
  });

  it('origem do pop aceita só coordenadas', () => {
    expect(normalizeStep({ fx: 'pop', target: 'g', origin: '450 410' })?.origin).toBe('450 410');
    expect(normalizeStep({ fx: 'pop', target: 'g', origin: 'url(x)' })?.origin).toBeUndefined();
  });

  it('transição: tipo válido, ponto preso entre 0 e 1, passos normalizados', () => {
    const live = normalizeLiveDeck(
      {
        slides: [
          {},
          {
            in: {
              kind: 'collapse',
              from: '.col',
              into: 'svg',
              point: [2, -1],
              steps: [{ fx: 'draw', target: 'line', each: 'wave' }, { fx: 'nope', target: 'x' }],
            },
          },
          { in: { kind: 'teleport', from: '.a' } },
        ],
      },
      3,
    )!;
    expect(live.slides[1].in).toEqual({
      kind: 'collapse',
      from: '.col',
      into: 'svg',
      point: [1, 0],
      steps: [{ fx: 'draw', target: 'line', each: 'wave' }],
    });
    expect(live.slides[2].in).toBeUndefined();
  });

  it('builds vazios somem e cada build vira um clique', () => {
    const live = normalizeLiveDeck(
      { slides: [{ builds: [[{ fx: 'wipe', target: '.b', from: 'left' }], [], 'x', [{ fx: 'fade', target: '.c' }]] }] },
      1,
    )!;
    expect(live.slides[0].builds).toEqual([[{ fx: 'wipe', target: '.b', from: 'left' }], [{ fx: 'fade', target: '.c' }]]);
  });
});

describe('sanitizeLiveCss', () => {
  it('não deixa fechar a tag <style>, importar nem usar esquema de script', () => {
    const css = sanitizeLiveCss('a{color:red}</style><script>alert(1)</script>@import url(x);b{background:url(javascript:alert(1))}')!;
    expect(css).not.toMatch(/<\//);
    expect(css).not.toMatch(/@import/i);
    expect(css).not.toMatch(/javascript:/i);
    expect(css).toContain('a{color:red}');
  });
});

describe('documento do iframe', () => {
  const live = normalizeLiveDeck({ slides: [{ enter: [{ fx: 'lines', target: 'h1' }] }] }, 1)!;
  const build = (html: string) =>
    buildLiveDeckDocument({
      source: { width: 1920, height: 1080, fonts: ['Inter'], slides: [{ html, css: 'h1{color:red}' }] },
      live,
      sanitize: (s) => s.replace(/<script[\s\S]*?<\/script>/gi, ''),
      gsapSrc: 'window.gsap={};',
      runtimeSrc: 'window.rt=1;',
      apiBase: 'https://api.exemplo.com/api',
      fontData: {},
    });

  it('o JSON dos slides não fecha a tag <script> mesmo com HTML hostil', () => {
    const doc = build('<h1>Oi</h1></script><script>alert(1)</script>');
    const dataTag = doc.slice(doc.indexOf('id="deck-data">'), doc.indexOf('</script>', doc.indexOf('id="deck-data">')));
    expect(dataTag).not.toContain('<');
    expect(doc.match(/<script/g)).toHaveLength(3); // dados + gsap + runtime, nada mais
  });

  it('o JSON volta intacto quando o runtime lê', () => {
    const value = { html: '<h1>A & B</h1> ', n: 1 };
    expect(JSON.parse(jsonForScript(value))).toEqual(value);
  });
});
