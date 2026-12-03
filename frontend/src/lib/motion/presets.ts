import { MOTION_CSS_EASING, GSAP_EASING } from './tokens';
import type { MotionPresetId, SlideTransitionType } from './types';

export interface RoleMotionSpec {
  durationMs: number;
  distanceY: number;
  scaleFrom: number;
  baseDelayMs: number;
  staggerStepMs: number;
  maxStaggerMs: number;
}

export interface MotionPresetSpec {
  id: MotionPresetId;
  label: string;
  description: string;
  defaultTransition: SlideTransitionType;
  cssEasing: string;
  gsapEasing: string;
  lead: RoleMotionSpec;
  support: RoleMotionSpec;
  media: RoleMotionSpec;
  decoration: { durationMs: number; baseDelayMs: number };
}

export const MOTION_PRESETS: Record<MotionPresetId, MotionPresetSpec> = {
  none: {
    id: 'none',
    label: 'Estático',
    description: 'Sem animação interna — corte imediato.',
    defaultTransition: 'none',
    cssEasing: MOTION_CSS_EASING.easeOutStrong,
    gsapEasing: GSAP_EASING.easeOutStrong,
    lead: { durationMs: 0, distanceY: 0, scaleFrom: 1, baseDelayMs: 0, staggerStepMs: 0, maxStaggerMs: 0 },
    support: { durationMs: 0, distanceY: 0, scaleFrom: 1, baseDelayMs: 0, staggerStepMs: 0, maxStaggerMs: 0 },
    media: { durationMs: 0, distanceY: 0, scaleFrom: 1, baseDelayMs: 0, staggerStepMs: 0, maxStaggerMs: 0 },
    decoration: { durationMs: 0, baseDelayMs: 0 },
  },
  editorial: {
    id: 'editorial',
    label: 'Editorial',
    description: 'Entrada limpa com hierarquia tipográfica e respiro.',
    defaultTransition: 'slide',
    cssEasing: MOTION_CSS_EASING.easeOutStrong,
    gsapEasing: GSAP_EASING.easeOutStrong,
    lead: { durationMs: 520, distanceY: 16, scaleFrom: 1, baseDelayMs: 40, staggerStepMs: 0, maxStaggerMs: 0 },
    support: { durationMs: 440, distanceY: 10, scaleFrom: 1, baseDelayMs: 110, staggerStepMs: 55, maxStaggerMs: 260 },
    media: { durationMs: 580, distanceY: 12, scaleFrom: 0.96, baseDelayMs: 90, staggerStepMs: 60, maxStaggerMs: 220 },
    decoration: { durationMs: 360, baseDelayMs: 60 },
  },
  kinetic: {
    id: 'kinetic',
    label: 'Cinético',
    description: 'Ritmo ágil para Reels, Stories e apresentações dinâmicas.',
    defaultTransition: 'deck-spring',
    cssEasing: MOTION_CSS_EASING.easeQuintOut,
    gsapEasing: GSAP_EASING.easeExpoOut,
    lead: { durationMs: 380, distanceY: 22, scaleFrom: 0.96, baseDelayMs: 20, staggerStepMs: 0, maxStaggerMs: 0 },
    support: { durationMs: 320, distanceY: 14, scaleFrom: 0.98, baseDelayMs: 80, staggerStepMs: 42, maxStaggerMs: 190 },
    media: { durationMs: 420, distanceY: 16, scaleFrom: 0.94, baseDelayMs: 60, staggerStepMs: 45, maxStaggerMs: 180 },
    decoration: { durationMs: 260, baseDelayMs: 40 },
  },
  'spring-fluid': {
    id: 'spring-fluid',
    label: 'Mola Orgânica',
    description: 'Resposta tátil com física elástica sutil.',
    defaultTransition: 'deck-spring',
    cssEasing: MOTION_CSS_EASING.easeDrawer,
    gsapEasing: GSAP_EASING.easeOutStrong,
    lead: { durationMs: 480, distanceY: 18, scaleFrom: 0.95, baseDelayMs: 30, staggerStepMs: 0, maxStaggerMs: 0 },
    support: { durationMs: 420, distanceY: 12, scaleFrom: 0.97, baseDelayMs: 95, staggerStepMs: 50, maxStaggerMs: 220 },
    media: { durationMs: 520, distanceY: 14, scaleFrom: 0.93, baseDelayMs: 75, staggerStepMs: 55, maxStaggerMs: 200 },
    decoration: { durationMs: 340, baseDelayMs: 50 },
  },
  minimal: {
    id: 'minimal',
    label: 'Minimalista',
    description: 'Micro-deslocamento discreto e foco absoluto no conteúdo.',
    defaultTransition: 'fade',
    cssEasing: MOTION_CSS_EASING.easeOutStrong,
    gsapEasing: GSAP_EASING.easeOutStrong,
    lead: { durationMs: 320, distanceY: 8, scaleFrom: 1, baseDelayMs: 20, staggerStepMs: 0, maxStaggerMs: 0 },
    support: { durationMs: 280, distanceY: 6, scaleFrom: 1, baseDelayMs: 70, staggerStepMs: 35, maxStaggerMs: 140 },
    media: { durationMs: 360, distanceY: 6, scaleFrom: 0.98, baseDelayMs: 50, staggerStepMs: 40, maxStaggerMs: 140 },
    decoration: { durationMs: 240, baseDelayMs: 30 },
  },
  cinematic: {
    id: 'cinematic',
    label: 'Cinematográfico',
    description: 'Coreografia ampla com reveal suave de mídia e títulos.',
    defaultTransition: 'zoom',
    cssEasing: MOTION_CSS_EASING.easeInOutStrong,
    gsapEasing: GSAP_EASING.easeExpoOut,
    lead: { durationMs: 680, distanceY: 20, scaleFrom: 0.97, baseDelayMs: 60, staggerStepMs: 0, maxStaggerMs: 0 },
    support: { durationMs: 560, distanceY: 12, scaleFrom: 1, baseDelayMs: 160, staggerStepMs: 70, maxStaggerMs: 320 },
    media: { durationMs: 720, distanceY: 14, scaleFrom: 0.93, baseDelayMs: 120, staggerStepMs: 75, maxStaggerMs: 280 },
    decoration: { durationMs: 460, baseDelayMs: 90 },
  },
};
