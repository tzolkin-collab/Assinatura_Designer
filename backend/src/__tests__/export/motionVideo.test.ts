import { describe, expect, it } from 'vitest';
import { buildMotionDocument, liveForRender } from '../../export/motionVideo.js';

const source = {
  width: 1080,
  height: 1350,
  fonts: ['Inter'],
  slides: [
    { html: '<h1 class="s1-title">Um</h1><script>alert(1)</script>', css: '.s1-title{color:red}' },
    { html: '<h1 class="s2-title">Dois </script> fim</h1>' },
  ],
  live: {
    version: 1,
    slides: [
      { enter: [{ fx: 'rise', target: '.s1-title' }], css: '.x{color:blue}</style><script>' },
      { enter: [{ fx: 'explodir', target: '.s2-title' }] },
    ],
  },
};

describe('documento do vídeo MP4', () => {
  it('roteiro: um item por slide; o que não passa na validação vira slide sem movimento', () => {
    const live = liveForRender(source.live, 3);
    expect(live.slides).toHaveLength(3);
    expect(live.slides[0]!.enter).toEqual([{ fx: 'rise', target: '.s1-title' }]);
    expect(live.slides[0]!.css).not.toContain('</');
    expect(live.slides[1]).toEqual({});
    expect(live.slides[2]).toEqual({});
  });

  it('peça sem roteiro também tem documento: slides sem movimento', () => {
    expect(liveForRender(undefined, 2)).toEqual({ slides: [{}, {}] });
    expect(liveForRender('lixo', 1)).toEqual({ slides: [{}] });
  });

  it('liga o modo vídeo, embute os scripts e não deixa o conteúdo fechar a tag', () => {
    const html = buildMotionDocument({ source, gsapSrc: '/*gsap*/', runtimeSrc: '/*runtime*/ var a = "</script>";', hold: 1 });
    const data = html.match(/<script type="application\/json" id="deck-data">([\s\S]*?)<\/script>/)![1]!;
    const payload = JSON.parse(data);
    expect(payload.render).toEqual({ hold: 1 });
    expect(payload.width).toBe(1080);
    expect(payload.slides).toHaveLength(2);
    expect(payload.slides[0].html).not.toContain('<script');
    expect(payload.live.slides).toHaveLength(2);
    // três scripts: os dados, o GSAP e o runtime. Nada do conteúdo abriu ou fechou outro.
    expect(html.match(/<script/g)).toHaveLength(3);
    expect(html.match(/<\/script>/g)).toHaveLength(3);
    expect(html).toContain('fonts.googleapis.com');
  });
});
