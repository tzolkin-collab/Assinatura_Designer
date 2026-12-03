export type MotionPresetId =
  | 'none'
  | 'editorial'
  | 'kinetic'
  | 'spring-fluid'
  | 'minimal'
  | 'cinematic';

export type SlideTransitionType =
  | 'none'
  | 'fade'
  | 'slide'
  | 'zoom'
  | 'wipe'
  | 'deck-spring';

export type MotionSpeed = 'slow' | 'normal' | 'fast';

export type ElementMotionRole =
  | 'lead'
  | 'support'
  | 'media'
  | 'svg-draw'
  | 'counter'
  | 'decoration'
  | 'static';

export interface SlideMotionOverride {
  preset?: MotionPresetId;
  transition?: SlideTransitionType;
  durationSec?: number;
}

export interface DeckMotionConfig {
  preset: MotionPresetId;
  transition: SlideTransitionType;
  speed: MotionSpeed;
  slideDurationSec: number;
  enableGestures: boolean;
  enableParallax: boolean;
  enableSvgDraw: boolean;
  perSlide?: Record<number, SlideMotionOverride>;
}

export const MOTION_PRESET_IDS: readonly MotionPresetId[] = [
  'none',
  'editorial',
  'kinetic',
  'spring-fluid',
  'minimal',
  'cinematic',
];

export const SLIDE_TRANSITION_TYPES: readonly SlideTransitionType[] = [
  'none',
  'fade',
  'slide',
  'zoom',
  'wipe',
  'deck-spring',
];

export const MOTION_SPEEDS: readonly MotionSpeed[] = ['slow', 'normal', 'fast'];

export const DEFAULT_PRESENTATION_MOTION: DeckMotionConfig = {
  preset: 'editorial',
  transition: 'slide',
  speed: 'normal',
  slideDurationSec: 6,
  enableGestures: true,
  enableParallax: false,
  enableSvgDraw: true,
};

export const DEFAULT_INSTAGRAM_REEL_MOTION: DeckMotionConfig = {
  preset: 'kinetic',
  transition: 'deck-spring',
  speed: 'fast',
  slideDurationSec: 3.5,
  enableGestures: true,
  enableParallax: true,
  enableSvgDraw: true,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value);
}

/**
 * Normaliza qualquer objeto vindo do banco (`content.motion` ou `hostingConfig.motion`)
 * garantindo valores válidos e limites seguros.
 */
export function normalizeMotionConfig(
  raw: unknown,
  fallback: DeckMotionConfig = DEFAULT_PRESENTATION_MOTION,
): DeckMotionConfig {
  if (!isRecord(raw)) {
    return { ...fallback };
  }

  const preset = isOneOf(raw.preset, MOTION_PRESET_IDS) ? raw.preset : fallback.preset;
  const transition = isOneOf(raw.transition, SLIDE_TRANSITION_TYPES)
    ? raw.transition
    : fallback.transition;
  const speed = isOneOf(raw.speed, MOTION_SPEEDS) ? raw.speed : fallback.speed;

  const rawDuration = typeof raw.slideDurationSec === 'number' && Number.isFinite(raw.slideDurationSec)
    ? raw.slideDurationSec
    : fallback.slideDurationSec;
  const slideDurationSec = Math.min(30, Math.max(1.5, rawDuration));

  const enableGestures = typeof raw.enableGestures === 'boolean'
    ? raw.enableGestures
    : fallback.enableGestures;
  const enableParallax = typeof raw.enableParallax === 'boolean'
    ? raw.enableParallax
    : fallback.enableParallax;
  const enableSvgDraw = typeof raw.enableSvgDraw === 'boolean'
    ? raw.enableSvgDraw
    : fallback.enableSvgDraw;

  let perSlide: Record<number, SlideMotionOverride> | undefined;
  if (isRecord(raw.perSlide)) {
    const clean: Record<number, SlideMotionOverride> = {};
    for (const [k, v] of Object.entries(raw.perSlide)) {
      const idx = Number(k);
      if (!Number.isInteger(idx) || idx < 0 || !isRecord(v)) continue;
      const entry: SlideMotionOverride = {};
      if (isOneOf(v.preset, MOTION_PRESET_IDS)) entry.preset = v.preset;
      if (isOneOf(v.transition, SLIDE_TRANSITION_TYPES)) entry.transition = v.transition;
      if (typeof v.durationSec === 'number' && Number.isFinite(v.durationSec)) {
        entry.durationSec = Math.min(30, Math.max(1.5, v.durationSec));
      }
      if (Object.keys(entry).length > 0) clean[idx] = entry;
    }
    if (Object.keys(clean).length > 0) perSlide = clean;
  }

  return {
    preset,
    transition,
    speed,
    slideDurationSec,
    enableGestures,
    enableParallax,
    enableSvgDraw,
    ...(perSlide ? { perSlide } : {}),
  };
}

/**
 * Resolve a configuração efetiva de um slide específico considerando overrides em `perSlide`.
 */
export function resolveSlideMotion(
  config: DeckMotionConfig,
  slideIndex: number,
): DeckMotionConfig {
  const override = config.perSlide?.[slideIndex];
  if (!override) return config;
  return {
    ...config,
    preset: override.preset ?? config.preset,
    transition: override.transition ?? config.transition,
    slideDurationSec: override.durationSec ?? config.slideDurationSec,
  };
}
