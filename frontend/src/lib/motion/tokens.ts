import type { MotionSpeed } from './types';

export const MOTION_BEZIER = {
  easeOutStrong: [0.23, 1, 0.32, 1] as const,
  easeInOutStrong: [0.77, 0, 0.175, 1] as const,
  easeDrawer: [0.32, 0.72, 0, 1] as const,
  easeQuintOut: [0.22, 1, 0.36, 1] as const,
};

export const MOTION_CSS_EASING = {
  easeOutStrong: 'cubic-bezier(0.23, 1, 0.32, 1)',
  easeInOutStrong: 'cubic-bezier(0.77, 0, 0.175, 1)',
  easeDrawer: 'cubic-bezier(0.32, 0.72, 0, 1)',
  easeQuintOut: 'cubic-bezier(0.22, 1, 0.36, 1)',
} as const;

export const GSAP_EASING = {
  easeOutStrong: 'power4.out',
  easeExpoOut: 'expo.out',
  easeInOutStrong: 'power3.inOut',
} as const;

export interface UnifiedSpringSpec {
  /** Motion (`motion/react`) */
  motion: { type: 'spring'; stiffness: number; damping: number; mass: number };
  /** React Spring (`@react-spring/web`) */
  reactSpring: { tension: number; friction: number; mass: number };
  /** Remotion (`spring`) */
  remotion: { stiffness: number; damping: number; mass: number };
}

export const SPRING_SNAPPY: UnifiedSpringSpec = {
  motion: { type: 'spring', stiffness: 420, damping: 32, mass: 0.9 },
  reactSpring: { tension: 380, friction: 30, mass: 0.9 },
  remotion: { stiffness: 320, damping: 28, mass: 0.9 },
};

export const SPRING_FLUID: UnifiedSpringSpec = {
  motion: { type: 'spring', stiffness: 260, damping: 26, mass: 1 },
  reactSpring: { tension: 240, friction: 26, mass: 1 },
  remotion: { stiffness: 220, damping: 24, mass: 1 },
};

export const SPRING_GENTLE: UnifiedSpringSpec = {
  motion: { type: 'spring', stiffness: 170, damping: 24, mass: 1.05 },
  reactSpring: { tension: 170, friction: 24, mass: 1.05 },
  remotion: { stiffness: 150, damping: 22, mass: 1.05 },
};

export const SPRING_DECK: UnifiedSpringSpec = {
  motion: { type: 'spring', stiffness: 300, damping: 30, mass: 1 },
  reactSpring: { tension: 280, friction: 28, mass: 1 },
  remotion: { stiffness: 240, damping: 26, mass: 1 },
};

export const SPEED_MULTIPLIER: Record<MotionSpeed, number> = {
  slow: 1.35,
  normal: 1,
  fast: 0.72,
};

export function scaleDurationMs(baseMs: number, speed: MotionSpeed): number {
  return Math.round(baseMs * SPEED_MULTIPLIER[speed]);
}

export function scaleDurationSec(baseSec: number, speed: MotionSpeed): number {
  return Number((baseSec * SPEED_MULTIPLIER[speed]).toFixed(3));
}

/**
 * Stagger orgânico não-uniforme (gaps decrescentes com teto máximo).
 * Evita efeito mecânico de metrônomo e impede que itens tardios atrasem a leitura.
 */
export function computeShrinkingDelay(
  index: number,
  baseStepMs: number,
  maxTotalMs: number,
): number {
  if (index <= 0 || baseStepMs <= 0 || maxTotalMs <= 0) return 0;
  let total = 0;
  let step = baseStepMs;
  for (let i = 0; i < index; i++) {
    total += step;
    step *= 0.78;
    if (total >= maxTotalMs) return Math.round(maxTotalMs);
  }
  return Math.round(Math.min(total, maxTotalMs));
}
