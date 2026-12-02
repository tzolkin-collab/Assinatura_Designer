import { SPEED_MULTIPLIER } from '../tokens';
import type { DeckMotionConfig } from '../types';

export interface CompositionTimelineEntry {
  index: number;
  startFrame: number;
  durationFrames: number;
}

export interface CompositionTimeline {
  fps: number;
  transitionFrames: number;
  durationInFrames: number;
  entries: CompositionTimelineEntry[];
}

/**
 * Função pura que calcula os quadros exatos da composição Remotion (30fps padrão)
 * respeitando a duração individual (`perSlide`) e a velocidade global.
 */
export function computeCompositionTimeline(
  slideCount: number,
  motion: DeckMotionConfig,
  fps = 30,
): CompositionTimeline {
  const safeCount = Math.max(1, slideCount);
  const transitionFrames = motion.transition === 'none'
    ? 0
    : Math.max(8, Math.round(0.45 * fps * SPEED_MULTIPLIER[motion.speed]));

  const entries: CompositionTimelineEntry[] = [];
  let cursor = 0;

  for (let i = 0; i < safeCount; i++) {
    const overrideSec = motion.perSlide?.[i]?.durationSec;
    const sec = overrideSec ?? motion.slideDurationSec;
    const durationFrames = Math.max(
      transitionFrames + 15,
      Math.round(sec * fps),
    );
    entries.push({
      index: i,
      startFrame: cursor,
      durationFrames,
    });
    cursor += durationFrames;
  }

  return {
    fps,
    transitionFrames,
    durationInFrames: Math.max(30, cursor),
    entries,
  };
}
