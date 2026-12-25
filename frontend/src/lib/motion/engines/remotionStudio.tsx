'use client';

import { useMemo } from 'react';
import {
  AbsoluteFill,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { Player } from '@remotion/player';
import type { HtmlDesignPostContent, HtmlSlideContent } from '@/types';
import { API_BASE } from '@/lib/api/client';
import { fontFaceCss, parseFontRefs, remoteFontHrefs } from '@/lib/design/fontFamilies';
import { buildSlideMotionCss } from '../cssGenerator';
import { SPRING_DECK } from '../tokens';
import {
  DEFAULT_PRESENTATION_MOTION,
  resolveSlideMotion,
  type DeckMotionConfig,
} from '../types';
import { computeCompositionTimeline } from './remotionTimeline';

export type AssinaturaDeckCompositionProps = {
  content: HtmlDesignPostContent;
  motion: DeckMotionConfig;
  brandName?: string;
};

function sanitizeSlidePiece(s: string): string {
  return String(s)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?(?:iframe|object|embed|link|meta)[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

function buildCompositionSlideDoc(
  slide: HtmlSlideContent,
  content: HtmlDesignPostContent,
  motion: DeckMotionConfig,
  slideIndex: number,
): string {
  const css = sanitizeSlidePiece(slide.css ?? '');
  const html = sanitizeSlidePiece(slide.html ?? '');
  const ownFaces = parseFontRefs(content.fontFaces);
  const motionCss = buildSlideMotionCss(motion, slideIndex);

  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${remoteFontHrefs(content.fonts ?? [], ownFaces).map((href) => `<link href="${href}" rel="stylesheet">`).join('\n')}
<style>${fontFaceCss(ownFaces, API_BASE)}*{margin:0;padding:0;box-sizing:border-box;}html,body{width:${content.width}px;height:${content.height}px;overflow:hidden;}.slide-root{width:${content.width}px;height:${content.height}px;position:relative;overflow:hidden;}${css}\n${motionCss}</style>
</head><body><div class="slide-root">${html}</div></body></html>`;
}

function SlideSceneFrame({
  slide,
  slideIndex,
  durationFrames,
  transitionFrames,
  content,
  motion,
}: {
  slide: HtmlSlideContent;
  slideIndex: number;
  durationFrames: number;
  transitionFrames: number;
  content: HtmlDesignPostContent;
  motion: DeckMotionConfig;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const slideMotion = resolveSlideMotion(motion, slideIndex);
  const tFrames = Math.max(1, transitionFrames);

  const springProg = spring({
    frame,
    fps,
    config: SPRING_DECK.remotion,
    durationInFrames: tFrames + 6,
  });

  const enterProgress = slideMotion.transition === 'none'
    ? 1
    : interpolate(frame, [0, tFrames], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  const exitStart = Math.max(tFrames, durationFrames - tFrames);
  const exitProgress = slideMotion.transition === 'none'
    ? 0
    : interpolate(frame, [exitStart, durationFrames], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
      });

  const kenBurnsScale = slideMotion.preset === 'cinematic' || slideMotion.preset === 'kinetic'
    ? interpolate(frame, [0, durationFrames], [1, 1.022], { extrapolateRight: 'clamp' })
    : 1;

  let opacity = enterProgress * (1 - exitProgress);
  let translateX = 0;
  let scale = kenBurnsScale;
  let clipPath = 'inset(0% 0% 0% 0%)';

  if (slideMotion.transition === 'slide') {
    translateX = interpolate(enterProgress, [0, 1], [64, 0]) - interpolate(exitProgress, [0, 1], [0, 48]);
  } else if (slideMotion.transition === 'deck-spring') {
    translateX = interpolate(springProg, [0, 1], [96, 0]) - interpolate(exitProgress, [0, 1], [0, 60]);
    scale = kenBurnsScale * interpolate(springProg, [0, 1], [0.965, 1]);
  } else if (slideMotion.transition === 'zoom') {
    scale = kenBurnsScale * interpolate(enterProgress, [0, 1], [0.94, 1]);
  } else if (slideMotion.transition === 'wipe') {
    const rightInset = Math.round(interpolate(enterProgress, [0, 1], [100, 0]));
    clipPath = `inset(0% 0% 0% ${rightInset}%)`;
    opacity = 1 - exitProgress * 0.4;
  } else if (slideMotion.transition === 'none') {
    opacity = 1;
  }

  const srcDoc = useMemo(
    () => buildCompositionSlideDoc(slide, content, slideMotion, slideIndex),
    [slide, content, slideMotion, slideIndex],
  );

  return (
    <AbsoluteFill
      style={{
        opacity,
        transform: `translate3d(${translateX}px, 0, 0) scale(${scale})`,
        clipPath,
        backgroundColor: '#0b0b0c',
      }}
    >
      <iframe
        title={`Remotion Slide ${slideIndex + 1}`}
        sandbox=""
        srcDoc={srcDoc}
        scrolling="no"
        style={{
          width: content.width,
          height: content.height,
          border: 0,
          pointerEvents: 'none',
          display: 'block',
        }}
      />
    </AbsoluteFill>
  );
}

export function AssinaturaDeckComposition({
  content,
  motion,
}: AssinaturaDeckCompositionProps) {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const slides = content.slides ?? [];
  const timeline = useMemo(
    () => computeCompositionTimeline(slides.length, motion, 30),
    [slides.length, motion],
  );

  const totalProgress = durationInFrames > 1 ? frame / (durationInFrames - 1) : 1;

  return (
    <AbsoluteFill style={{ backgroundColor: '#0b0b0c', overflow: 'hidden' }}>
      {timeline.entries.map((entry) => {
        const slide = slides[entry.index];
        if (!slide) return null;
        return (
          <Sequence
            key={entry.index}
            from={entry.startFrame}
            durationInFrames={entry.durationFrames}
          >
            <SlideSceneFrame
              slide={slide}
              slideIndex={entry.index}
              durationFrames={entry.durationFrames}
              transitionFrames={timeline.transitionFrames}
              content={content}
              motion={motion}
            />
          </Sequence>
        );
      })}

      {/* Barra de progresso contínua da composição */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 5,
          backgroundColor: 'rgba(255,255,255,0.16)',
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${Math.min(100, Math.max(0, totalProgress * 100))}%`,
            backgroundColor: '#ea580c',
          }}
        />
      </div>
    </AbsoluteFill>
  );
}

export interface RemotionDeckPlayerProps {
  content: HtmlDesignPostContent;
  motion?: DeckMotionConfig | null;
  brandName?: string;
  autoPlay?: boolean;
  loop?: boolean;
  className?: string;
}

export function RemotionDeckPlayer({
  content,
  motion,
  brandName,
  autoPlay = false,
  loop = true,
  className,
}: RemotionDeckPlayerProps) {
  const effectiveMotion = motion ?? DEFAULT_PRESENTATION_MOTION;
  const slideCount = content.slides?.length ?? 0;
  const width = Math.max(320, content.width || 1080);
  const height = Math.max(320, content.height || 1080);

  const timeline = useMemo(
    () => computeCompositionTimeline(slideCount, effectiveMotion, 30),
    [slideCount, effectiveMotion],
  );

  const inputProps = useMemo<AssinaturaDeckCompositionProps>(
    () => ({
      content,
      motion: effectiveMotion,
      brandName,
    }),
    [content, effectiveMotion, brandName],
  );

  if (slideCount === 0) {
    return (
      <div
        className={className}
        style={{
          display: 'grid',
          placeItems: 'center',
          minHeight: 240,
          color: '#888',
          fontSize: 13,
        }}
      >
        Nenhum slide disponível para o player de vídeo.
      </div>
    );
  }

  return (
    <div
      className={className}
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Player
        component={AssinaturaDeckComposition}
        inputProps={inputProps}
        durationInFrames={timeline.durationInFrames}
        fps={timeline.fps}
        compositionWidth={width}
        compositionHeight={height}
        controls
        loop={loop}
        autoPlay={autoPlay}
        clickToPlay
        style={{
          width: '100%',
          maxHeight: '100%',
          aspectRatio: `${width} / ${height}`,
          borderRadius: 10,
          overflow: 'hidden',
          background: '#0b0b0c',
        }}
      />
    </div>
  );
}
