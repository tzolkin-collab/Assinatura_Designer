'use client';

import React from 'react';
import {
  formatNativeAiCost,
  type ArtistAdvice,
  type ArtistChoice,
  type NativeAiEstimate,
  type NativeAiScope,
} from '@/lib/api/nativeAi';
import ArtistModelPicker from './ArtistModelPicker';
import styles from './NativeAiGate.module.css';

export const NATIVE_AI_TITLE_ID = 'native-ai-title';

export interface NativeAiPromptProps {
  scope: NativeAiScope;
  /** null enquanto a expectativa de gasto carrega. */
  estimates: NativeAiEstimate[] | null;
  semEstimativa: boolean;
  /** Só existe quando quem perguntou consegue mandar a opção de modelo junto. */
  artist: ArtistAdvice | null;
  choice: ArtistChoice | null;
  onChoice: (choice: ArtistChoice) => void;
  onAnswer: (ok: boolean) => void;
}

const COPY: Record<NativeAiScope, { title: string; text: string }> = {
  acao: {
    title: 'Usar a IA do Designer nesta ação?',
    text: 'Ela tem custo e só roda quando você ativa. O gasto vai para a conta de IA do projeto.',
  },
  conversa: {
    title: 'Usar a IA do Designer nesta conversa?',
    text:
      'Ela tem custo e só roda quando você ativa. Vale para esta conversa: as próximas mensagens seguem sem ' +
      'perguntar, e você desliga quando quiser, ao lado do campo de mensagem. O gasto vai para a conta de IA do projeto.',
  },
};

function rotulo(e: NativeAiEstimate, scope: NativeAiScope, extra: boolean): string {
  if (scope === 'conversa') {
    if (e.feature === 'chat') return 'Cada mensagem';
    if (e.feature === 'pipeline') return 'Cada geração da peça';
    return e.label;
  }
  return extra && e.feature === 'pipeline' ? 'Se esta mensagem gerar a peça' : e.label;
}

/** O conteúdo da janela de ativação. O estado e a fila ficam no NativeAiGate. */
export default function NativeAiPrompt({
  scope,
  estimates,
  semEstimativa,
  artist,
  choice,
  onChoice,
  onAnswer,
}: NativeAiPromptProps) {
  const principal = estimates?.[0];
  const extras = estimates?.slice(1) ?? [];
  const porReferencia = estimates?.some((e) => e.basis === 'referencia');
  const copy = COPY[scope];

  return (
    <>
      {/* O foco começa no título, não num botão. Um Enter dado por hábito (o mesmo que enviou a
          mensagem) não cancela o envio nem ativa um gasto sem a pessoa ver o valor. Tab leva às
          opções e aos botões. */}
      <h2 id={NATIVE_AI_TITLE_ID} className={styles.title} tabIndex={-1} data-autofocus="">
        {copy.title}
      </h2>
      <p className={styles.text}>{copy.text}</p>

      <div className={styles.costs} aria-live="polite">
        {!estimates && !semEstimativa && <span className={styles.muted}>Calculando a expectativa de gasto…</span>}
        {semEstimativa && (
          <span className={styles.warn}>Não foi possível calcular a expectativa de gasto agora.</span>
        )}
        {principal && (
          <div className={styles.row}>
            <span>{rotulo(principal, scope, false)}</span>
            <strong>cerca de {formatNativeAiCost(principal)}</strong>
          </div>
        )}
        {extras.map((e) => (
          <div key={e.feature} className={styles.row}>
            <span>{rotulo(e, scope, true)}</span>
            <strong>mais cerca de {formatNativeAiCost(e)}</strong>
          </div>
        ))}
        {estimates && estimates.length > 0 && (
          <span className={styles.muted}>
            {porReferencia
              ? 'Valor de referência: ainda não há execuções suficientes para tirar uma média. O gasto real pode variar.'
              : 'Mediana das últimas execuções deste tipo. O gasto real pode variar.'}
          </span>
        )}
      </div>

      {artist && (
        <ArtistModelPicker
          advice={artist}
          value={choice}
          onChange={onChoice}
          name="native-ai-artist"
          footnote={scope === 'conversa' ? 'Dá para trocar depois, no controle "IA ativa".' : undefined}
        />
      )}

      <div className={styles.actions}>
        <button type="button" className={styles.secondary} onClick={() => onAnswer(false)}>
          Não usar
        </button>
        <button type="button" className={styles.primary} onClick={() => onAnswer(true)}>
          {scope === 'conversa' ? 'Ativar nesta conversa' : 'Ativar e continuar'}
        </button>
      </div>
    </>
  );
}
