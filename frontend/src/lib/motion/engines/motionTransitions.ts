import type { Variants } from 'motion/react';
import { MOTION_BEZIER, SPRING_DECK, SPRING_SNAPPY, scaleDurationSec } from '../tokens';
import type { MotionSpeed, SlideTransitionType } from '../types';

export const TAP_SPRING = SPRING_SNAPPY.motion;

export const POPOVER_VARIANTS: Variants = {
  hidden: {
    opacity: 0,
    scale: 0.95,
    y: 6,
  },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      duration: 0.18,
      ease: MOTION_BEZIER.easeOutStrong,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: 4,
    transition: {
      duration: 0.13,
      ease: MOTION_BEZIER.easeOutStrong,
    },
  },
};

/**
 * Variantes direcionais (`custom = direction: 1 | -1`) para `AnimatePresence mode="popLayout"`.
 * Nunca usa `scale(0)` e mantém simetria de entrada/saída conforme a direção da navegação.
 */
export function getSlideTransitionVariants(
  transition: SlideTransitionType,
  speed: MotionSpeed,
  reducedMotion: boolean,
): Variants {
  if (transition === 'none') {
    return {
      enter: { opacity: 1 },
      center: { opacity: 1 },
      exit: { opacity: 1 },
    };
  }

  if (reducedMotion || transition === 'fade') {
    const dur = scaleDurationSec(reducedMotion ? 0.16 : 0.28, speed);
    return {
      enter: { opacity: 0 },
      center: {
        opacity: 1,
        transition: { duration: dur, ease: MOTION_BEZIER.easeOutStrong },
      },
      exit: {
        opacity: 0,
        transition: { duration: dur * 0.8, ease: MOTION_BEZIER.easeOutStrong },
      },
    };
  }

  if (transition === 'zoom') {
    const dur = scaleDurationSec(0.36, speed);
    return {
      enter: (dir: number) => ({
        opacity: 0,
        scale: dir >= 0 ? 0.94 : 1.04,
      }),
      center: {
        opacity: 1,
        scale: 1,
        transition: { duration: dur, ease: MOTION_BEZIER.easeOutStrong },
      },
      exit: (dir: number) => ({
        opacity: 0,
        scale: dir >= 0 ? 1.03 : 0.95,
        transition: { duration: dur * 0.78, ease: MOTION_BEZIER.easeOutStrong },
      }),
    };
  }

  if (transition === 'wipe') {
    const dur = scaleDurationSec(0.38, speed);
    return {
      enter: (dir: number) => ({
        opacity: 0.7,
        clipPath: dir >= 0 ? 'inset(0% 0% 0% 100%)' : 'inset(0% 100% 0% 0%)',
      }),
      center: {
        opacity: 1,
        clipPath: 'inset(0% 0% 0% 0%)',
        transition: { duration: dur, ease: MOTION_BEZIER.easeInOutStrong },
      },
      exit: (dir: number) => ({
        opacity: 0.6,
        clipPath: dir >= 0 ? 'inset(0% 100% 0% 0%)' : 'inset(0% 0% 0% 100%)',
        transition: { duration: dur * 0.85, ease: MOTION_BEZIER.easeInOutStrong },
      }),
    };
  }

  if (transition === 'deck-spring') {
    return {
      enter: (dir: number) => ({
        opacity: 0,
        x: dir >= 0 ? '18%' : '-18%',
        scale: 0.97,
      }),
      center: {
        opacity: 1,
        x: '0%',
        scale: 1,
        transition: SPRING_DECK.motion,
      },
      exit: (dir: number) => ({
        opacity: 0,
        x: dir >= 0 ? '-14%' : '14%',
        scale: 0.97,
        transition: { duration: scaleDurationSec(0.24, speed), ease: MOTION_BEZIER.easeOutStrong },
      }),
    };
  }

  // Padrão: 'slide'
  const dur = scaleDurationSec(0.34, speed);
  return {
    enter: (dir: number) => ({
      opacity: 0,
      x: dir >= 0 ? '8%' : '-8%',
    }),
    center: {
      opacity: 1,
      x: '0%',
      transition: { duration: dur, ease: MOTION_BEZIER.easeOutStrong },
    },
    exit: (dir: number) => ({
      opacity: 0,
      x: dir >= 0 ? '-6%' : '6%',
      transition: { duration: dur * 0.8, ease: MOTION_BEZIER.easeOutStrong },
    }),
  };
}
