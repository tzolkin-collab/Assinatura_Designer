'use client';

import { animate, createDrawable, stagger } from 'animejs';

export interface SvgDrawOptions {
  durationMs?: number;
  reducedMotion?: boolean;
}

/**
 * Desenha traços SVG usando Anime.js v4 (`createDrawable` + `animate` + `stagger`).
 * Retorna função de cancelamento segura para cleanup de hooks/efeitos.
 */
export function animateSvgContainer(
  root: HTMLElement | SVGElement | null,
  opts: SvgDrawOptions = {},
): () => void {
  if (!root) return () => {};
  if (opts.reducedMotion) {
    const anim = animate(root, {
      opacity: [0, 1],
      duration: 180,
      ease: 'outQuad',
    });
    return () => {
      anim.revert();
    };
  }

  const paths = root.querySelectorAll('path, line, polyline, circle, rect');
  if (paths.length === 0) return () => {};

  const drawables = createDrawable(paths);
  if (drawables.length === 0) return () => {};

  const anim = animate(drawables, {
    draw: ['0 0', '0 1'],
    duration: opts.durationMs ?? 560,
    delay: stagger(45),
    ease: 'outCubic',
  });

  return () => {
    anim.revert();
  };
}

export interface CounterAnimationOptions {
  durationMs?: number;
  prefix?: string;
  suffix?: string;
  reducedMotion?: boolean;
}

/**
 * Interpola contadores numéricos (ex.: índice de slide, percentual ou métrica)
 * usando Anime.js v4, respeitando `prefers-reduced-motion`.
 */
export function animateCounterValue(
  el: HTMLElement | null,
  from: number,
  to: number,
  opts: CounterAnimationOptions = {},
): () => void {
  if (!el) return () => {};
  const prefix = opts.prefix ?? '';
  const suffix = opts.suffix ?? '';

  if (opts.reducedMotion || from === to) {
    el.textContent = `${prefix}${Math.round(to)}${suffix}`;
    return () => {};
  }

  const state = { value: from };
  const anim = animate(state, {
    value: to,
    duration: opts.durationMs ?? 320,
    ease: 'outCubic',
    onUpdate: () => {
      el.textContent = `${prefix}${Math.round(state.value)}${suffix}`;
    },
  });

  return () => {
    anim.revert();
  };
}
