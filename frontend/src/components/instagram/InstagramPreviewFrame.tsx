'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Heart,
  MessageCircle,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import type { HtmlDesignPostContent } from '@/types';
import {
  DEFAULT_INSTAGRAM_REEL_MOTION,
  DEFAULT_PRESENTATION_MOTION,
  SpringDiv,
  useSpringDeckGesture,
  type DeckMotionConfig,
} from '@/lib/motion';
import styles from './InstagramPreviewFrame.module.css';

const HtmlSlideRenderer = dynamic(
  () => import('@/components/design-document/HtmlSlideRenderer'),
  { ssr: false },
);

const RemotionDeckPlayer = dynamic(
  () => import('@/lib/motion/engines/remotionStudio').then((mod) => mod.RemotionDeckPlayer),
  { ssr: false },
);

export type InstagramSurfaceMode = 'feed' | 'story' | 'reel' | 'grid';

function inferSurface(content: HtmlDesignPostContent): InstagramSurfaceMode {
  if (content.format === 'reel') return 'reel';
  if (content.format === 'story') return 'story';
  const w = content.width || 1080;
  const h = content.height || 1080;
  if (h / w >= 1.65) return 'story';
  return 'feed';
}

export interface InstagramPreviewFrameProps {
  content: HtmlDesignPostContent;
  brandName?: string;
  activeSlide?: number;
  onSlideChange?: (index: number) => void;
  motion?: DeckMotionConfig | null;
}

export default function InstagramPreviewFrame({
  content,
  brandName = 'assinatura.marca',
  activeSlide: controlledSlide,
  onSlideChange,
  motion,
}: InstagramPreviewFrameProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const slides = content.slides ?? [];
  const slideCount = slides.length;
  const [internalSlide, setInternalSlide] = useState(0);
  const safeIndex = Math.min(
    Math.max(controlledSlide ?? internalSlide, 0),
    Math.max(0, slideCount - 1),
  );

  const [surfaceOverride, setSurfaceOverride] = useState<InstagramSurfaceMode | null>(null);
  const surface = surfaceOverride ?? inferSurface(content);
  const [showSafeZones, setShowSafeZones] = useState(true);
  const [useVideoPlayer, setUseVideoPlayer] = useState(content.format === 'reel');

  const setSlide = (idx: number) => {
    const clamped = Math.min(Math.max(idx, 0), Math.max(0, slideCount - 1));
    if (controlledSlide === undefined) setInternalSlide(clamped);
    onSlideChange?.(clamped);
  };

  const gesture = useSpringDeckGesture({
    index: safeIndex,
    count: slideCount,
    onNext: () => setSlide(safeIndex + 1),
    onPrev: () => setSlide(safeIndex - 1),
    enabled: !useVideoPlayer && slideCount > 1,
    reducedMotion,
  });

  const w = Math.max(320, content.width || 1080);
  const h = Math.max(320, content.height || 1080);
  const isVertical = h / w >= 1.6;
  const is4x5 = Math.abs(w / h - 0.8) < 0.08;
  const effectiveMotion = motion ?? (surface === 'reel' ? DEFAULT_INSTAGRAM_REEL_MOTION : DEFAULT_PRESENTATION_MOTION);
  const handleName = brandName.toLowerCase().replace(/[^a-z0-9._]+/g, '.') || 'marca';

  const mediaAspect = surface === 'grid'
    ? '1 / 1'
    : surface === 'story' || surface === 'reel'
      ? (isVertical ? `${w} / ${h}` : '9 / 16')
      : `${w} / ${h}`;

  return (
    <div className={styles.wrap}>
      <div className={styles.controls}>
        <div className={styles.modeGroup} role="group" aria-label="Superfície do Instagram">
          {(['feed', 'grid', 'story', 'reel'] as InstagramSurfaceMode[]).map((m) => (
            <button
              key={m}
              type="button"
              className={[styles.modeBtn, surface === m ? styles.modeBtnActive : ''].join(' ')}
              onClick={() => setSurfaceOverride(m)}
            >
              {m === 'feed' ? 'Feed' : m === 'grid' ? 'Grid 1:1' : m === 'story' ? 'Story' : 'Reels'}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={[styles.toolBtn, showSafeZones ? styles.toolBtnOn : ''].join(' ')}
          onClick={() => setShowSafeZones((v) => !v)}
          title="Mostrar zonas seguras e área de corte do Instagram"
        >
          <ShieldCheck size={13} /> Zonas seguras
        </button>

        <button
          type="button"
          className={[styles.toolBtn, useVideoPlayer ? styles.toolBtnOn : ''].join(' ')}
          onClick={() => setUseVideoPlayer((v) => !v)}
          title="Alternar entre carrossel interativo e Player de Vídeo Remotion"
        >
          <Clapperboard size={13} /> {useVideoPlayer ? 'Player Vídeo' : 'Simular Vídeo'}
        </button>
      </div>

      <div className={[styles.phoneShell, (surface === 'story' || surface === 'reel') ? styles.phoneShellTall : ''].join(' ')}>
        {surface === 'feed' && (
          <div className={styles.igHeader}>
            <div className={styles.avatar}>
              <Sparkles size={11} />
            </div>
            <span className={styles.handle}>{handleName}</span>
            {slideCount > 1 && (
              <span className={styles.counterPill}>
                {safeIndex + 1}/{slideCount}
              </span>
            )}
          </div>
        )}

        <div className={styles.viewport} style={{ aspectRatio: mediaAspect }}>
          {useVideoPlayer ? (
            <RemotionDeckPlayer
              content={content}
              motion={effectiveMotion}
              brandName={brandName}
              autoPlay
              loop
            />
          ) : (
            <SpringDiv
              className={styles.gestureStage}
              style={{ x: gesture.x, scale: gesture.scale }}
              {...gesture.bind}
            >
              <HtmlSlideRenderer
                content={content}
                activeSlide={safeIndex}
                mode={surface === 'grid' ? 'cover' : 'contain'}
                motion={effectiveMotion}
                motionPlayback={surface === 'reel' ? 'play' : 'static'}
                hideNav
              />
            </SpringDiv>
          )}

          {/* Guias de Zonas Seguras do Instagram */}
          {showSafeZones && (surface === 'story' || surface === 'reel') && (
            <div className={styles.safeOverlay} aria-hidden="true">
              <div className={styles.safeTop} style={{ height: `${(250 / 1920) * 100}%` }}>
                <span>Topo reservado (perfil / câmera)</span>
              </div>
              {surface === 'reel' && (
                <div className={styles.safeRight} style={{ width: `${(160 / 1080) * 100}%` }}>
                  <span>Ações Reels</span>
                </div>
              )}
              <div
                className={styles.safeBottom}
                style={{ height: `${((surface === 'reel' ? 380 : 340) / 1920) * 100}%` }}
              >
                <span>{surface === 'reel' ? 'Área de legenda / áudio (Reels)' : 'Área de resposta (Story)'}</span>
              </div>
            </div>
          )}

          {showSafeZones && surface === 'feed' && is4x5 && (
            <div className={styles.safeOverlay} aria-hidden="true">
              <div className={styles.cropLineTop} style={{ top: `${(135 / 1350) * 100}%` }}>
                <span>Corte Grid 1:1</span>
              </div>
              <div className={styles.cropLineBottom} style={{ bottom: `${(135 / 1350) * 100}%` }} />
            </div>
          )}

          {/* Barras de Story/Reels no topo */}
          {(surface === 'story' || surface === 'reel') && slideCount > 0 && (
            <div className={styles.storyBars}>
              {slides.map((_, i) => (
                <span
                  key={i}
                  className={[styles.storyBar, i <= safeIndex ? styles.storyBarActive : ''].join(' ')}
                />
              ))}
            </div>
          )}

          {!useVideoPlayer && slideCount > 1 && (
            <>
              {safeIndex > 0 && (
                <button
                  type="button"
                  className={[styles.navArrow, styles.navArrowLeft].join(' ')}
                  onClick={() => setSlide(safeIndex - 1)}
                  aria-label="Slide anterior"
                >
                  <ChevronLeft size={15} />
                </button>
              )}
              {safeIndex < slideCount - 1 && (
                <button
                  type="button"
                  className={[styles.navArrow, styles.navArrowRight].join(' ')}
                  onClick={() => setSlide(safeIndex + 1)}
                  aria-label="Próximo slide"
                >
                  <ChevronRight size={15} />
                </button>
              )}
            </>
          )}
        </div>

        {surface === 'feed' && (
          <div className={styles.igFooter}>
            <div className={styles.igIcons}>
              <Heart size={16} />
              <MessageCircle size={16} />
              <Send size={16} />
              {slideCount > 1 && (
                <div className={styles.dots}>
                  {slides.map((_, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setSlide(i)}
                      aria-label={`Lâmina ${i + 1}`}
                      className={[styles.dot, i === safeIndex ? styles.dotActive : ''].join(' ')}
                    />
                  ))}
                </div>
              )}
              <Bookmark size={16} className={styles.bookmark} />
            </div>
            <div className={styles.igCaption}>
              <strong>{handleName}</strong>{' '}
              <span>{slideCount > 1 ? `Carrossel com ${slideCount} lâminas · arraste para navegar` : 'Criativo pronto para exportação'}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
