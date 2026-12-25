'use client';

import { motion as m, MotionConfig } from 'motion/react';
import styles from './CreativeFormatBar.module.css';

export type CreativeFormatPresetId =
  | 'auto'
  | 'presentation-16x9'
  | 'ig-single-4x5'
  | 'ig-single-1x1'
  | 'ig-carousel-4x5'
  | 'ig-carousel-1x1'
  | 'ig-story-9x16'
  | 'ig-reel-9x16'
  | 'ebook-a4';

export interface CreativeFormatOption {
  id: CreativeFormatPresetId;
  label: string;
  badge?: string;
  directive?: string;
}

export const CREATIVE_FORMAT_OPTIONS: readonly CreativeFormatOption[] = [
  { id: 'auto', label: 'Livre' },
  {
    id: 'presentation-16x9',
    label: 'Apresentação',
    badge: '16:9',
    directive: '[FORMATO SOLICITADO: Apresentação animada 16:9 (1920x1080) — usar dispatch presentation]',
  },
  {
    id: 'ebook-a4',
    label: 'E-book',
    badge: 'A4',
    directive: '[FORMATO SOLICITADO: E-book / material A4 vertical (210x297 mm), publicação editorial para ler e imprimir, sem animação — usar dispatch ebook]',
  },
  {
    id: 'ig-single-4x5',
    label: 'Feed IG',
    badge: '4:5',
    directive: '[FORMATO SOLICITADO: Post único Instagram 4:5 (1080x1350) — usar dispatch single:4x5]',
  },
  {
    id: 'ig-single-1x1',
    label: 'Feed IG',
    badge: '1:1',
    directive: '[FORMATO SOLICITADO: Post único Instagram 1:1 (1080x1080) — usar dispatch single:1x1]',
  },
  {
    id: 'ig-carousel-4x5',
    label: 'Carrossel',
    badge: '4:5',
    directive: '[FORMATO SOLICITADO: Carrossel Instagram 4:5 (1080x1350) — usar dispatch carousel:4x5]',
  },
  {
    id: 'ig-carousel-1x1',
    label: 'Carrossel',
    badge: '1:1',
    directive: '[FORMATO SOLICITADO: Carrossel Instagram 1:1 (1080x1080) — usar dispatch carousel:1x1]',
  },
  {
    id: 'ig-story-9x16',
    label: 'Story',
    badge: '9:16',
    directive: '[FORMATO SOLICITADO: Story Instagram 9:16 (1080x1920) com zonas seguras — usar dispatch story:9x16]',
  },
  {
    id: 'ig-reel-9x16',
    label: 'Reels',
    badge: '9:16',
    directive: '[FORMATO SOLICITADO: Reels animado Instagram 9:16 (1080x1920) com motion cinético — usar dispatch reel:9x16]',
  },
];

export function formatDirectiveForPreset(id: CreativeFormatPresetId): string | null {
  return CREATIVE_FORMAT_OPTIONS.find((o) => o.id === id)?.directive ?? null;
}

export interface CreativeFormatBarProps {
  value: CreativeFormatPresetId;
  onChange: (next: CreativeFormatPresetId) => void;
  disabled?: boolean;
}

export default function CreativeFormatBar({
  value,
  onChange,
  disabled = false,
}: CreativeFormatBarProps) {
  return (
    <MotionConfig reducedMotion="user">
      <div className={styles.bar} role="radiogroup" aria-label="Formato do criativo">
        {CREATIVE_FORMAT_OPTIONS.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onChange(opt.id)}
              className={[styles.pill, active ? styles.pillActive : ''].join(' ')}
            >
              {active && (
                <m.span
                  layoutId="creative-format-active-bg"
                  className={styles.activeBg}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <span className={styles.pillText}>{opt.label}</span>
              {opt.badge && <span className={styles.badge}>{opt.badge}</span>}
            </button>
          );
        })}
      </div>
    </MotionConfig>
  );
}
