import { describe, it, expect } from 'vitest';
import {
  DEFAULT_INSTAGRAM_REEL_MOTION,
  DEFAULT_PRESENTATION_MOTION,
  normalizeMotionConfig,
  resolveSlideMotion,
} from '../types';
import { computeShrinkingDelay } from '../tokens';
import { buildSlideMotionCss } from '../cssGenerator';
import { getSlideTransitionVariants } from '../engines/motionTransitions';
import { computeCompositionTimeline } from '../engines/remotionTimeline';

describe('Motor Unificado de Motion', () => {
  it('normaliza configurações parciais ou inválidas com limites seguros', () => {
    const normalized = normalizeMotionConfig({
      preset: 'kinetic',
      transition: 'invalida',
      slideDurationSec: 120,
      perSlide: {
        '0': { preset: 'cinematic', durationSec: 0.2 },
        '-1': { preset: 'none' },
      },
    });

    expect(normalized.preset).toBe('kinetic');
    expect(normalized.transition).toBe(DEFAULT_PRESENTATION_MOTION.transition);
    expect(normalized.slideDurationSec).toBe(30);
    expect(normalized.perSlide?.[0]?.preset).toBe('cinematic');
    expect(normalized.perSlide?.[0]?.durationSec).toBe(1.5);
    expect(normalized.perSlide?.[-1]).toBeUndefined();

    const slide0 = resolveSlideMotion(normalized, 0);
    expect(slide0.preset).toBe('cinematic');
    expect(slide0.slideDurationSec).toBe(1.5);
  });

  it('gera stagger não-uniforme decrescente com teto máximo', () => {
    const d0 = computeShrinkingDelay(0, 60, 200);
    const d1 = computeShrinkingDelay(1, 60, 200);
    const d2 = computeShrinkingDelay(2, 60, 200);
    const d10 = computeShrinkingDelay(10, 60, 200);

    expect(d0).toBe(0);
    expect(d1).toBe(60);
    expect(d2 - d1).toBeLessThan(d1 - d0);
    expect(d10).toBe(200);
  });

  it('gera CSS declarativo com GPU-only keyframes e prefers-reduced-motion, ou vazio para preset none', () => {
    expect(buildSlideMotionCss({ ...DEFAULT_PRESENTATION_MOTION, preset: 'none' })).toBe('');

    const css = buildSlideMotionCss(DEFAULT_INSTAGRAM_REEL_MOTION, 0);
    expect(css).toContain('@keyframes agyLeadEnter');
    expect(css).toContain('[data-motion="lead"]');
    expect(css).toContain('[data-motion="svg-draw"]');
    expect(css).toContain('[data-motion="static"]');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).not.toContain('scale(0)');
  });

  it('produz variantes direcionais simétricas sem scale(0) e respeita reducedMotion', () => {
    const zoom = getSlideTransitionVariants('zoom', 'normal', false);
    const enterFn = zoom.enter as (dir: number) => { opacity: number; scale: number };
    const exitFn = zoom.exit as (dir: number) => { opacity: number; scale: number };

    expect(enterFn(1).scale).toBeGreaterThanOrEqual(0.9);
    expect(exitFn(1).scale).toBeGreaterThanOrEqual(0.9);
    expect(enterFn(1).scale).not.toBe(enterFn(-1).scale);

    const reduced = getSlideTransitionVariants('deck-spring', 'fast', true);
    expect(reduced.enter).toEqual({ opacity: 0 });
  });

  it('calcula timeline matemática de frames para Remotion em 30fps', () => {
    const tl = computeCompositionTimeline(4, {
      ...DEFAULT_PRESENTATION_MOTION,
      slideDurationSec: 4,
      perSlide: { 1: { durationSec: 6 } },
    }, 30);

    expect(tl.fps).toBe(30);
    expect(tl.entries).toHaveLength(4);
    expect(tl.entries[0]?.durationFrames).toBe(120);
    expect(tl.entries[1]?.durationFrames).toBe(180);
    expect(tl.durationInFrames).toBe(120 + 180 + 120 + 120);
  });
});
