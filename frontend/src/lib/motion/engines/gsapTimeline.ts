'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import gsap from 'gsap';
import { MOTION_PRESETS } from '../presets';
import { SPEED_MULTIPLIER } from '../tokens';
import type { DeckMotionConfig } from '../types';

export interface GsapStageController {
  progress: number;
  isPlaying: boolean;
  play: () => void;
  pause: () => void;
  restart: () => void;
  seek: (normalized: number) => void;
  cleanup: () => void;
}

/**
 * Cria uma timeline GSAP com labels nomeados (`lead`, `support`, `media`, `accent`)
 * para coreografar camadas externas do palco (frame, barra de progresso, badges e overlay).
 * Totalmente reversível e segura contra interrupções via `gsap.context()`.
 */
export function createStageChoreographyTimeline(
  container: HTMLElement,
  config: DeckMotionConfig,
  onProgress?: (p: number) => void,
  onComplete?: () => void,
): {
  timeline: gsap.core.Timeline;
  cleanup: () => void;
} {
  const presetSpec = MOTION_PRESETS[config.preset] ?? MOTION_PRESETS.editorial;
  const speedScale = 1 / SPEED_MULTIPLIER[config.speed];

  const ctx = gsap.context(() => {}, container);
  const tl = gsap.timeline({
    paused: true,
    onUpdate: () => onProgress?.(tl.progress()),
    onComplete: () => onComplete?.(),
  });

  if (config.preset === 'none') {
    tl.set(container, { opacity: 1 });
    return { timeline: tl, cleanup: () => ctx.revert() };
  }

  const stageLead = container.querySelectorAll('[data-gsap-role="lead"]');
  const stageSupport = container.querySelectorAll('[data-gsap-role="support"]');
  const stageMedia = container.querySelectorAll('[data-gsap-role="media"]');
  const stageAccent = container.querySelectorAll('[data-gsap-role="accent"]');

  tl.addLabel('lead', 0);
  if (stageLead.length > 0) {
    tl.fromTo(
      stageLead,
      { autoAlpha: 0, y: Math.min(18, presetSpec.lead.distanceY), scale: presetSpec.lead.scaleFrom },
      {
        autoAlpha: 1,
        y: 0,
        scale: 1,
        duration: presetSpec.lead.durationMs / 1000,
        ease: presetSpec.gsapEasing,
        clearProps: 'transform',
      },
      'lead',
    );
  }

  tl.addLabel('media', 0.06);
  if (stageMedia.length > 0) {
    tl.fromTo(
      stageMedia,
      { autoAlpha: 0, scale: presetSpec.media.scaleFrom },
      {
        autoAlpha: 1,
        scale: 1,
        duration: presetSpec.media.durationMs / 1000,
        ease: presetSpec.gsapEasing,
        clearProps: 'transform',
      },
      'media',
    );
  }

  tl.addLabel('support', 0.1);
  if (stageSupport.length > 0) {
    tl.fromTo(
      stageSupport,
      { autoAlpha: 0, y: Math.min(12, presetSpec.support.distanceY) },
      {
        autoAlpha: 1,
        y: 0,
        duration: presetSpec.support.durationMs / 1000,
        ease: presetSpec.gsapEasing,
        stagger: { amount: 0.16, from: 'start' },
        clearProps: 'transform',
      },
      'support',
    );
  }

  tl.addLabel('accent', 0.18);
  if (stageAccent.length > 0) {
    tl.fromTo(
      stageAccent,
      { autoAlpha: 0 },
      {
        autoAlpha: 1,
        duration: presetSpec.decoration.durationMs / 1000,
        ease: presetSpec.gsapEasing,
      },
      'accent',
    );
  }

  // Se o container não tiver filhos anotados, anima sutilmente o próprio container sem scale(0).
  if (
    stageLead.length === 0
    && stageMedia.length === 0
    && stageSupport.length === 0
    && stageAccent.length === 0
  ) {
    tl.fromTo(
      container,
      { opacity: 0.9, scale: 0.985 },
      { opacity: 1, scale: 1, duration: 0.36, ease: presetSpec.gsapEasing, clearProps: 'transform' },
      0,
    );
  }

  tl.timeScale(speedScale);

  return {
    timeline: tl,
    cleanup: () => {
      tl.kill();
      ctx.revert();
    },
  };
}

export function useGsapStageTimeline(
  containerRef: RefObject<HTMLElement | null>,
  config: DeckMotionConfig,
  triggerKey: string | number,
  reducedMotion: boolean,
): GsapStageController {
  const [progress, setProgress] = useState(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    cleanupRef.current?.();
    timelineRef.current = null;
    cleanupRef.current = null;

    if (!el || reducedMotion || config.preset === 'none') {
      return undefined;
    }

    const { timeline, cleanup } = createStageChoreographyTimeline(
      el,
      config,
      (p) => setProgress(p),
      () => {
        setIsPlaying(false);
        setProgress(1);
      },
    );
    timelineRef.current = timeline;
    cleanupRef.current = cleanup;

    const rafId = requestAnimationFrame(() => {
      setIsPlaying(true);
      timeline.play(0);
    });

    return () => {
      cancelAnimationFrame(rafId);
      cleanup();
      timelineRef.current = null;
      cleanupRef.current = null;
    };
  }, [containerRef, config, triggerKey, reducedMotion]);

  const play = useCallback(() => {
    const tl = timelineRef.current;
    if (!tl) return;
    setIsPlaying(true);
    tl.play();
  }, []);

  const pause = useCallback(() => {
    const tl = timelineRef.current;
    if (!tl) return;
    tl.pause();
    setIsPlaying(false);
  }, []);

  const restart = useCallback(() => {
    const tl = timelineRef.current;
    if (!tl) return;
    setIsPlaying(true);
    tl.restart();
  }, []);

  const seek = useCallback((normalized: number) => {
    const tl = timelineRef.current;
    if (!tl) return;
    const clamped = Math.min(1, Math.max(0, normalized));
    tl.pause();
    tl.progress(clamped);
    setProgress(clamped);
    setIsPlaying(false);
  }, []);

  const cleanup = useCallback(() => {
    cleanupRef.current?.();
    timelineRef.current = null;
  }, []);

  return { progress, isPlaying, play, pause, restart, seek, cleanup };
}
