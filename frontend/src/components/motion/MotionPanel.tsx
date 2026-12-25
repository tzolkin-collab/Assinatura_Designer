'use client';

import { useState } from 'react';
import { Clapperboard, Film, Loader2, Play, RotateCcw, Save, Sparkles } from 'lucide-react';
import type { HtmlDesignPostContent } from '@/types';
import {
  MOTION_PRESETS,
  MOTION_PRESET_IDS,
  SLIDE_TRANSITION_TYPES,
  exportAnimatedDeckToWebm,
  type DeckMotionConfig,
  type MotionPresetId,
  type MotionSpeed,
  type SlideTransitionType,
  type VideoExportProgress,
} from '@/lib/motion';
import styles from './MotionPanel.module.css';

const TRANSITION_LABELS: Record<SlideTransitionType, string> = {
  none: 'Corte direto',
  fade: 'Fade suave',
  slide: 'Deslizar lateral',
  zoom: 'Zoom editorial',
  wipe: 'Cortina (Wipe)',
  'deck-spring': 'Deck Mola',
};

const SPEED_LABELS: Record<MotionSpeed, string> = {
  slow: 'Lenta',
  normal: 'Normal',
  fast: 'Rápida',
};

export interface MotionPanelProps {
  postId?: string;
  content: HtmlDesignPostContent;
  value: DeckMotionConfig;
  onChange: (next: DeckMotionConfig) => void;
  onReplay: () => void;
  onOpenVideoPlayer?: () => void;
  onSave?: (config: DeckMotionConfig) => Promise<void> | void;
  saving?: boolean;
  savedFlag?: boolean;
  canEdit?: boolean;
  fileNameBase?: string;
}

export default function MotionPanel({
  postId,
  content,
  value,
  onChange,
  onReplay,
  onOpenVideoPlayer,
  onSave,
  saving = false,
  savedFlag = false,
  canEdit = true,
  fileNameBase,
}: MotionPanelProps) {
  const [exportProgress, setExportProgress] = useState<VideoExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const selectPreset = (preset: MotionPresetId) => {
    const spec = MOTION_PRESETS[preset];
    onChange({
      ...value,
      preset,
      transition: value.transition === 'none' && preset !== 'none'
        ? spec.defaultTransition
        : preset === 'none'
          ? 'none'
          : value.transition,
    });
  };

  const handleExportVideo = async () => {
    if (!postId || exportProgress) return;
    setExportError(null);
    setExportProgress({ phase: 'fetching', done: 0, total: content.slides?.length ?? 1 });
    try {
      await exportAnimatedDeckToWebm({
        postId,
        content,
        motion: value,
        fileNameBase,
        onProgress: (p) => setExportProgress(p),
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Falha ao exportar vídeo.');
    } finally {
      setExportProgress(null);
    }
  };

  return (
    <div className={styles.root}>
      <div className={styles.header}>
        <div>
          <h3 className={styles.title}>
            <Sparkles size={14} /> Direção de Motion
          </h3>
          <p className={styles.subtitle}>
            Combina coreografia interna, transições direcionais, física de molas e vídeo Remotion.
          </p>
        </div>
        <button
          type="button"
          className={styles.replayBtn}
          onClick={onReplay}
          title="Reproduzir entrada deste slide"
        >
          <RotateCcw size={13} /> Replay
        </button>
      </div>

      <div className={styles.section}>
        <span className={styles.label}>Estilo de coreografia</span>
        <div className={styles.presetGrid}>
          {MOTION_PRESET_IDS.map((id) => {
            const spec = MOTION_PRESETS[id];
            const active = value.preset === id;
            return (
              <button
                key={id}
                type="button"
                className={[styles.presetCard, active ? styles.presetCardActive : ''].join(' ')}
                onClick={() => selectPreset(id)}
                disabled={!canEdit}
              >
                <span className={styles.presetName}>{spec.label}</span>
                <span className={styles.presetDesc}>{spec.description}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className={styles.section}>
        <span className={styles.label}>Transição entre slides</span>
        <div className={styles.chipRow}>
          {SLIDE_TRANSITION_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              className={[styles.chip, value.transition === t ? styles.chipActive : ''].join(' ')}
              onClick={() => onChange({ ...value, transition: t })}
              disabled={!canEdit}
            >
              {TRANSITION_LABELS[t]}
            </button>
          ))}
        </div>
      </div>

      <div className={styles.rowTwo}>
        <div className={styles.section}>
          <span className={styles.label}>Velocidade</span>
          <div className={styles.segmented}>
            {(['slow', 'normal', 'fast'] as MotionSpeed[]).map((spd) => (
              <button
                key={spd}
                type="button"
                className={[styles.segBtn, value.speed === spd ? styles.segBtnActive : ''].join(' ')}
                onClick={() => onChange({ ...value, speed: spd })}
                disabled={!canEdit}
              >
                {SPEED_LABELS[spd]}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.section}>
          <span className={styles.label}>Duração por cena ({value.slideDurationSec.toFixed(1)}s)</span>
          <input
            type="range"
            min={1.5}
            max={15}
            step={0.5}
            value={value.slideDurationSec}
            onChange={(e) => onChange({ ...value, slideDurationSec: Number(e.target.value) })}
            disabled={!canEdit}
            className={styles.range}
          />
        </div>
      </div>

      <div className={styles.section}>
        <span className={styles.label}>Recursos do motor unificado</span>
        <label className={styles.toggleRow}>
          <span>Gestos com física de mola (swipe / drag 1:1)</span>
          <input
            type="checkbox"
            checked={value.enableGestures}
            onChange={(e) => onChange({ ...value, enableGestures: e.target.checked })}
            disabled={!canEdit}
          />
        </label>
        <label className={styles.toggleRow}>
          <span>Parallax orgânico 3D ao mover o cursor</span>
          <input
            type="checkbox"
            checked={value.enableParallax}
            onChange={(e) => onChange({ ...value, enableParallax: e.target.checked })}
            disabled={!canEdit}
          />
        </label>
        <label className={styles.toggleRow}>
          <span>Desenho animado de traços SVG</span>
          <input
            type="checkbox"
            checked={value.enableSvgDraw}
            onChange={(e) => onChange({ ...value, enableSvgDraw: e.target.checked })}
            disabled={!canEdit}
          />
        </label>
      </div>

      {exportError && <div className={styles.error} role="alert">{exportError}</div>}

      <div className={styles.actions}>
        {onOpenVideoPlayer && (
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={onOpenVideoPlayer}
          >
            <Clapperboard size={14} /> Player Remotion
          </button>
        )}
        {postId && (
          <button
            type="button"
            className={styles.secondaryBtn}
            onClick={() => void handleExportVideo()}
            disabled={Boolean(exportProgress)}
          >
            {exportProgress ? (
              <>
                <Loader2 size={14} className={styles.spin} />
                {exportProgress.phase === 'fetching'
                  ? `Preparando ${exportProgress.done}/${exportProgress.total}`
                  : `Renderizando ${Math.round((exportProgress.done / Math.max(1, exportProgress.total)) * 100)}%`}
              </>
            ) : (
              <>
                <Film size={14} /> Exportar Vídeo (WebM)
              </>
            )}
          </button>
        )}
        {onSave && canEdit && (
          <button
            type="button"
            className={styles.primaryBtn}
            onClick={() => void onSave(value)}
            disabled={saving}
          >
            {saving ? (
              <><Loader2 size={14} className={styles.spin} /> Salvando…</>
            ) : savedFlag ? (
              <><Play size={14} /> Animação salva</>
            ) : (
              <><Save size={14} /> Salvar animação no deck</>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
