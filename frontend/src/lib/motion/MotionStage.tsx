'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion as m, useReducedMotion } from 'motion/react';
import dynamic from 'next/dynamic';
import type { HtmlDesignPostContent } from '@/types';
import { getSlideTransitionVariants } from './engines/motionTransitions';
import { useGsapStageTimeline } from './engines/gsapTimeline';
import { SpringDiv, useSpringDeckGesture, useSpringParallaxTilt } from './engines/springPhysics';
import { animateCounterValue } from './engines/animeSvg';
import {
  DEFAULT_PRESENTATION_MOTION,
  resolveSlideMotion,
  type DeckMotionConfig,
} from './types';

const HtmlSlideRenderer = dynamic(
  () => import('@/components/design-document/HtmlSlideRenderer'),
  { ssr: false },
);

export interface MotionStageProps {
  content: HtmlDesignPostContent;
  activeSlide: number;
  motionConfig?: DeckMotionConfig | null;
  onNext?: () => void;
  onPrev?: () => void;
  replayKey?: number;
  showCounter?: boolean;
  showProgressBar?: boolean;
  onStageClick?: () => void;
  className?: string;
}

/**
 * Palco unificado de apresentação animada:
 * - Motion (`motion/react`): transições direcionais entre slides (`AnimatePresence mode="popLayout"` + `MotionConfig reducedMotion="user"`).
 * - React Spring (`@react-spring/web`): gestos de swipe/drag 1:1 com rubber-band + parallax orgânico opcional.
 * - GSAP: timeline de entrada do palco (`lead / media / support / accent`) sincronizada.
 * - Anime.js: contador numérico animado com transição suave.
 * - CSS Declarativo (`buildSlideMotionCss`): coreografia interna segura por slide no `HtmlSlideRenderer`.
 */
export function MotionStage({
  content,
  activeSlide,
  motionConfig,
  onNext,
  onPrev,
  replayKey = 0,
  showCounter = false,
  showProgressBar = true,
  onStageClick,
  className,
}: MotionStageProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const baseMotion = motionConfig ?? DEFAULT_PRESENTATION_MOTION;
  const slideCount = content.slides?.length ?? 0;
  const safeIndex = Math.min(Math.max(activeSlide, 0), Math.max(0, slideCount - 1));
  const slideMotion = resolveSlideMotion(baseMotion, safeIndex);

  const [navTrack, setNavTrack] = useState<{ prev: number; current: number; dir: number }>({
    prev: safeIndex,
    current: safeIndex,
    dir: 1,
  });

  if (navTrack.current !== safeIndex) {
    setNavTrack({
      prev: navTrack.current,
      current: safeIndex,
      dir: safeIndex >= navTrack.current ? 1 : -1,
    });
  }

  const stageRef = useRef<HTMLDivElement>(null);
  const counterRef = useRef<HTMLSpanElement>(null);
  const prevSlideNumRef = useRef(safeIndex + 1);

  useGsapStageTimeline(
    stageRef,
    slideMotion,
    `${safeIndex}-${replayKey}`,
    reducedMotion,
  );

  useEffect(() => {
    const el = counterRef.current;
    const nextNum = safeIndex + 1;
    if (!el) {
      prevSlideNumRef.current = nextNum;
      return;
    }
    const cancel = animateCounterValue(el, prevSlideNumRef.current, nextNum, {
      durationMs: 280,
      reducedMotion,
    });
    prevSlideNumRef.current = nextNum;
    return cancel;
  }, [safeIndex, reducedMotion]);

  const noop = () => {};
  const gesture = useSpringDeckGesture({
    index: safeIndex,
    count: slideCount,
    onNext: onNext ?? noop,
    onPrev: onPrev ?? noop,
    enabled: slideMotion.enableGestures && slideCount > 1 && Boolean(onNext || onPrev),
    reducedMotion,
  });

  const parallax = useSpringParallaxTilt({
    enabled: slideMotion.enableParallax,
    reducedMotion,
    maxDeg: 2.2,
  });

  const variants = getSlideTransitionVariants(
    slideMotion.transition,
    slideMotion.speed,
    reducedMotion,
  );

  const progressPct = slideCount > 1 ? ((safeIndex + 1) / slideCount) * 100 : 100;

  return (
    <MotionConfig reducedMotion="user">
      <div
        ref={stageRef}
        className={className}
        onClick={onStageClick}
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          overflow: 'hidden',
          touchAction: 'pan-y',
          perspective: slideMotion.enableParallax ? 1200 : undefined,
        }}
        {...gesture.bind}
        {...parallax.bind}
      >
        <SpringDiv
          data-gsap-role="media"
          style={{
            position: 'absolute',
            inset: 0,
            x: gesture.x,
            scale: gesture.scale,
            rotateX: slideMotion.enableParallax ? parallax.rotateX : 0,
            rotateY: slideMotion.enableParallax ? parallax.rotateY : 0,
            transformStyle: 'preserve-3d',
          }}
        >
          <AnimatePresence mode="popLayout" initial={false} custom={navTrack.dir}>
            <m.div
              key={`${safeIndex}-${replayKey}`}
              custom={navTrack.dir}
              variants={variants}
              initial="enter"
              animate="center"
              exit="exit"
              style={{
                position: 'absolute',
                inset: 0,
              }}
            >
              <HtmlSlideRenderer
                content={content}
                activeSlide={safeIndex}
                motion={slideMotion}
                motionPlayback="play"
                replayKey={replayKey}
                hideNav
              />
            </m.div>
          </AnimatePresence>
        </SpringDiv>

        {showCounter && slideCount > 1 && (
          <div
            data-gsap-role="accent"
            style={{
              position: 'absolute',
              right: 18,
              bottom: 18,
              zIndex: 4,
              padding: '5px 11px',
              borderRadius: 999,
              background: 'rgba(10, 10, 10, 0.68)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              color: '#f5f5f5',
              fontSize: 12,
              fontWeight: 600,
              fontVariantNumeric: 'tabular-nums',
              backdropFilter: 'blur(8px)',
              pointerEvents: 'none',
            }}
          >
            <span ref={counterRef}>{safeIndex + 1}</span>
            <span style={{ opacity: 0.55 }}> / {slideCount}</span>
          </div>
        )}

        {showProgressBar && slideCount > 1 && (
          <div
            data-gsap-role="accent"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: 3,
              zIndex: 4,
              background: 'rgba(255, 255, 255, 0.12)',
              pointerEvents: 'none',
            }}
          >
            <m.div
              animate={{ width: `${progressPct}%` }}
              transition={{ duration: reducedMotion ? 0 : 0.28, ease: [0.23, 1, 0.32, 1] }}
              style={{
                height: '100%',
                background: 'var(--color-brand-fill, #ea580c)',
              }}
            />
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
