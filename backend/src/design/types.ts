import type { HtmlDesignSlide } from './htmlDesign.js';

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

export interface DeckMotionSpec {
  preset?: MotionPresetId;
  transition?: SlideTransitionType;
  speed?: MotionSpeed;
  slideDurationSec?: number;
  enableGestures?: boolean;
  enableParallax?: boolean;
  enableSvgDraw?: boolean;
}

/** Canonical serialized shape of `Post.content` for `html-design` decks. */
export interface HtmlSlideContent {
  kind?: string;
  width?: number;
  height?: number;
  fonts?: string[];
  slides?: HtmlDesignSlide[];
  motion?: DeckMotionSpec;
  [key: string]: unknown;
}
