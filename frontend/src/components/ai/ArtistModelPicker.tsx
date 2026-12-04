'use client';

import React from 'react';
import type { ArtistAdvice, ArtistChoice } from '@/lib/api/nativeAi';
import styles from './ArtistModelPicker.module.css';

interface ArtistModelPickerProps {
  advice: ArtistAdvice;
  value: ArtistChoice | null;
  onChange: (choice: ArtistChoice) => void;
  /** Nome do grupo de rádios: único por tela. */
  name: string;
  /** Uma linha a mais embaixo do motivo (ex.: onde trocar depois). */
  footnote?: string;
}

/**
 * Os modelos da arte em linhas, com o recomendado para a peça marcado e o motivo embaixo. Usado na
 * janela de ativação (a única vez que ela abre na conversa) e no controle "IA ativa", onde se troca
 * o modelo depois.
 */
export default function ArtistModelPicker({ advice, value, onChange, name, footnote }: ArtistModelPickerProps) {
  return (
    <fieldset className={styles.models} disabled={advice.locked}>
      <legend className={styles.title}>Modelo da arte</legend>
      {advice.options.map((o) => (
        <label key={o.choice} className={styles.model} data-checked={value === o.choice || undefined}>
          <input
            type="radio"
            name={name}
            className={styles.radio}
            checked={value === o.choice}
            onChange={() => onChange(o.choice)}
          />
          <span className={styles.name}>
            {o.label}
            {/* Na pausa não há o que decidir: a marca de recomendado só confundiria. */}
            {!advice.locked && o.choice === advice.recommended && <span className={styles.tag}>Recomendado</span>}
            <span className={styles.note}>{o.note}</span>
          </span>
        </label>
      ))}
      <span className={styles.reason}>
        {advice.locked
          ? 'Esta peça já começou neste modelo. A continuação usa o mesmo, para os slides não destoarem.'
          : advice.reason}
      </span>
      {footnote && !advice.locked && <span className={styles.reason}>{footnote}</span>}
    </fieldset>
  );
}
