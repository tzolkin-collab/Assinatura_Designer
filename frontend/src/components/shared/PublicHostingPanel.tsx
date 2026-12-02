'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Globe } from 'lucide-react';
import {
  MOTION_PRESETS,
  MOTION_PRESET_IDS,
  SLIDE_TRANSITION_TYPES,
  type DeckMotionConfig,
  type MotionPresetId,
  type SlideTransitionType,
} from '@/lib/motion';
import styles from './PublicHostingPanel.module.css';

interface PublicHostingBodyProps {
  publicSlug: string | null;
  autoplay: boolean;
  showCounter: boolean;
  onAutoplayChange: (value: boolean) => void;
  onShowCounterChange: (value: boolean) => void;
  motion?: DeckMotionConfig;
  onMotionChange?: (value: DeckMotionConfig) => void;
  publishing: boolean;
  error: string | null;
  onPublish: () => void | Promise<void>;
  onUnpublish: () => void | Promise<void>;
  onClose?: () => void;
  inline?: boolean;
}

function PublicHostingBody({
  publicSlug,
  autoplay,
  showCounter,
  onAutoplayChange,
  onShowCounterChange,
  motion,
  onMotionChange,
  publishing,
  error,
  onPublish,
  onUnpublish,
  onClose,
  inline,
}: PublicHostingBodyProps) {
  const [copied, setCopied] = useState(false);
  const [prevPublicSlug, setPrevPublicSlug] = useState(publicSlug);
  const [qrState, setQrState] = useState<{ url: string; dataUrl: string | null }>({ url: '', dataUrl: null });

  const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const publicUrl = publicSlug ? `${appOrigin}/apresentacao/${publicSlug}` : '';

  if (prevPublicSlug !== publicSlug) {
    setPrevPublicSlug(publicSlug);
    setCopied(false);
  }

  useEffect(() => {
    if (!publicUrl) return;
    let cancelled = false;
    import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(publicUrl, { margin: 1, width: 176 }))
      .then((dataUrl) => {
        if (!cancelled) setQrState({ url: publicUrl, dataUrl });
      })
      .catch(() => {
        if (!cancelled) setQrState({ url: publicUrl, dataUrl: null });
      });
    return () => {
      cancelled = true;
    };
  }, [publicUrl]);

  const qrDataUrl = publicUrl && qrState.url === publicUrl ? qrState.dataUrl : null;

  const handleCopyUrl = () => {
    if (!publicUrl) return;
    navigator.clipboard
      ?.writeText(publicUrl)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {});
  };

  if (publicSlug) {
    return (
      <>
        <div className={styles.urlRow}>
          <span className={styles.url} title={publicUrl}>
            {publicUrl}
          </span>
          <button
            type="button"
            onClick={handleCopyUrl}
            className={styles.iconBtn}
            aria-label="Copiar link"
            title="Copiar link"
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
          <a
            href={publicUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.iconBtn}
            aria-label="Abrir link"
            title="Abrir em nova aba"
          >
            <ExternalLink size={14} />
          </a>
        </div>
        {qrDataUrl && (
          <div className={styles.qr}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrDataUrl} alt="QR code do link público" width={132} height={132} />
          </div>
        )}
        {error && <p className={styles.error}>{error}</p>}
        <div className={inline ? undefined : styles.actions}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void onUnpublish();
            }}
            disabled={publishing}
            className={[styles.btn, styles.btnDanger, inline ? styles.btnFull : ''].filter(Boolean).join(' ')}
          >
            {inline && <Globe size={14} />}
            {publishing ? 'Despublicando…' : 'Despublicar'}
          </button>
          {!inline && onClose && (
            <button type="button" onClick={onClose} className={[styles.btn, styles.btnPrimary].join(' ')}>
              Fechar
            </button>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={showCounter}
          onChange={(e) => onShowCounterChange(e.target.checked)}
        />
        Mostrar contador de slides (ex.: &quot;2 / 6&quot;)
      </label>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={autoplay}
          onChange={(e) => onAutoplayChange(e.target.checked)}
        />
        Avançar automaticamente (autoplay)
      </label>
      {motion && onMotionChange && (
        <div className={styles.motionBox}>
          <label className={styles.motionField}>
            <span>Animação dos slides</span>
            <select
              value={motion.preset}
              onChange={(e) => onMotionChange({ ...motion, preset: e.target.value as MotionPresetId })}
            >
              {MOTION_PRESET_IDS.map((id) => (
                <option key={id} value={id}>{MOTION_PRESETS[id].label}</option>
              ))}
            </select>
          </label>
          <label className={styles.motionField}>
            <span>Transição</span>
            <select
              value={motion.transition}
              onChange={(e) => onMotionChange({ ...motion, transition: e.target.value as SlideTransitionType })}
            >
              {SLIDE_TRANSITION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t === 'none' ? 'Nenhuma' : t === 'fade' ? 'Fade' : t === 'slide' ? 'Deslizar' : t === 'zoom' ? 'Zoom' : t === 'wipe' ? 'Cortina' : 'Deck Mola'}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {error && <p className={styles.error}>{error}</p>}
      <div className={inline ? undefined : styles.actions}>
        {!inline && onClose && (
          <button type="button" onClick={onClose} className={styles.btn}>
            Cancelar
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void onPublish();
          }}
          disabled={publishing}
          className={[
            styles.btn,
            inline ? styles.btnFull : styles.btnPrimary,
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {inline && <Globe size={14} />}
          {publishing ? 'Publicando…' : inline ? 'Publicar apresentação' : 'Publicar'}
        </button>
      </div>
    </>
  );
}

export function PublicHostingInlinePanel(props: Omit<PublicHostingBodyProps, 'inline' | 'onClose'>) {
  return (
    <>
      <p className={styles.inlineHint}>
        Gera uma página pública navegável (sem login) com o design atual — um link vivo pra compartilhar, não um arquivo.
      </p>
      <PublicHostingBody {...props} inline />
    </>
  );
}

export function PublicHostingModal(props: Omit<PublicHostingBodyProps, 'inline'> & { onClose: () => void }) {
  return (
    <div className={styles.scrim} onMouseDown={props.onClose}>
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="host-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h3 id="host-title" className={styles.dialogTitle}>
          <Globe size={16} /> Hospedar apresentação
        </h3>
        <p className={styles.dialogText}>
          Publica uma página pública navegável (sem login) do design atual — botões de avançar/voltar, teclado e tela cheia.
        </p>
        <PublicHostingBody {...props} />
      </div>
    </div>
  );
}
