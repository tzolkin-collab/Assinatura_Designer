import { describe, it, expect } from 'vitest';
import { resolveCanvasSize } from '../../agents/pipeline';
import { resolvePostType, INSTAGRAM_SAFE_ZONES } from '../../design/canvasSize';

describe('resolveCanvasSize', () => {
  it('apresentação sempre 16:9, ignorando qualquer aspectRatio pedido', () => {
    expect(resolveCanvasSize('presentation')).toEqual({ width: 1920, height: 1080 });
    expect(resolveCanvasSize('presentation', '9:16')).toEqual({ width: 1920, height: 1080 });
  });

  it('design sem aspectRatio: mantém o padrão quadrado 1:1 (comportamento antigo preservado)', () => {
    expect(resolveCanvasSize('carousel')).toEqual({ width: 1080, height: 1080 });
  });

  it('design com aspectRatio: gera retrato de verdade — regressão do bug "todo Design nasce quadrado"', () => {
    expect(resolveCanvasSize('carousel', '9:16')).toEqual({ width: 1080, height: 1920 });
    expect(resolveCanvasSize('carousel', '4:5')).toEqual({ width: 1080, height: 1350 });
    expect(resolveCanvasSize('carousel', '3:4')).toEqual({ width: 1080, height: 1440 });
    expect(resolveCanvasSize('carousel', '16:9')).toEqual({ width: 1920, height: 1080 });
  });

  it('aspectRatio desconhecido cai pro padrão 1:1 em vez de quebrar', () => {
    expect(resolveCanvasSize('carousel', 'algo-invalido')).toEqual({ width: 1080, height: 1080 });
  });

  it('single, story e reel aplicam seus defaults oficiais do Instagram', () => {
    expect(resolveCanvasSize('single')).toEqual({ width: 1080, height: 1350 });
    expect(resolveCanvasSize('single', '1:1')).toEqual({ width: 1080, height: 1080 });
    expect(resolveCanvasSize('story')).toEqual({ width: 1080, height: 1920 });
    expect(resolveCanvasSize('reel')).toEqual({ width: 1080, height: 1920 });
  });
});

describe('resolvePostType e safe zones', () => {
  it('mapeia formatos para PostType do banco corretamente', () => {
    expect(resolvePostType('presentation')).toBe('PRESENTATION');
    expect(resolvePostType('single')).toBe('SINGLE_IMAGE');
    expect(resolvePostType('carousel')).toBe('CAROUSEL');
    expect(resolvePostType('story')).toBe('CAROUSEL');
    expect(resolvePostType('reel')).toBe('CAROUSEL');
  });

  it('expõe zonas seguras oficiais para Story, Reels e Feed 4:5', () => {
    expect(INSTAGRAM_SAFE_ZONES.story.top).toBe(250);
    expect(INSTAGRAM_SAFE_ZONES.reel.right).toBe(160);
    expect(INSTAGRAM_SAFE_ZONES.feed4x5.gridCropTop).toBe(135);
  });
});
