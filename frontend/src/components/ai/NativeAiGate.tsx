'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Modal from '@/components/ui/Modal';
import { api } from '@/lib/api/client';
import {
  formatNativeAiCost,
  nativeAiEstimateQuery,
  registerNativeAiAsk,
  type ArtistAdvice,
  type ArtistChoice,
  type NativeAiAnswer,
  type NativeAiEstimate,
  type NativeAiFeature,
  type NativeAiPiece,
} from '@/lib/api/nativeAi';
import styles from './NativeAiGate.module.css';

interface Pedido {
  features: NativeAiFeature[];
  piece?: NativeAiPiece;
  resolve: (answer: NativeAiAnswer) => void;
}

interface EstimateResponse {
  required: boolean;
  estimates: NativeAiEstimate[];
  artist?: ArtistAdvice;
}

/**
 * Janela única que pergunta antes de QUALQUER uso da IA nativa: mostra quanto a ação deve custar
 * e só segue com o "sim". Fica montada no AppShell; quem dispara a ação chama confirmNativeAi().
 *
 * Nas mensagens do chat, que podem gerar a peça, mostra também os modelos da arte, com o
 * recomendado para aquela peça já marcado e o motivo. A opção marcada volta junto com o "sim".
 */
export default function NativeAiGate() {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [estimates, setEstimates] = useState<NativeAiEstimate[] | null>(null);
  const [artist, setArtist] = useState<ArtistAdvice | null>(null);
  const [choice, setChoice] = useState<ArtistChoice | null>(null);
  const [semEstimativa, setSemEstimativa] = useState(false);
  const fila = useRef<Pedido[]>([]);

  // A pergunta que está na tela é sempre a primeira da fila, e só sai dela ao ser respondida.
  const proximo = useCallback(() => {
    fila.current.shift();
    setEstimates(null);
    setArtist(null);
    setChoice(null);
    setSemEstimativa(false);
    setPedido(fila.current[0] ?? null);
  }, []);

  useEffect(
    () =>
      registerNativeAiAsk(
        (features, piece) =>
          new Promise<NativeAiAnswer>((resolve) => {
            fila.current.push({ features, piece, resolve });
            // Já há uma pergunta na tela: esta espera a vez. A função só LÊ a fila: o React pode
            // chamá-la mais de uma vez, e tirar o item aqui dentro fazia a pergunta sumir sem resposta.
            setPedido((atual) => atual ?? fila.current[0] ?? null);
          }),
      ),
    [],
  );

  // Quem fechar a tela com uma pergunta aberta não ativou nada.
  useEffect(
    () => () => {
      fila.current.forEach((p) => p.resolve({ ok: false }));
      fila.current = [];
    },
    [],
  );

  useEffect(() => {
    if (!pedido) return;
    let vivo = true;
    api
      .get<EstimateResponse>(`/ai/native/estimate?${nativeAiEstimateQuery(pedido.features, pedido.piece)}`)
      .then((r) => {
        if (!vivo) return;
        setEstimates(r?.estimates ?? []);
        // As opções de modelo só aparecem quando quem perguntou consegue mandar a opção junto
        // (as mensagens do chat). Nas outras ações a janela não oferece o que não vai valer.
        const advice = pedido.piece ? (r?.artist ?? null) : null;
        setArtist(advice);
        setChoice(advice?.selected ?? null);
      })
      .catch(() => {
        // Sem estimativa a pessoa ainda pode decidir, mas sabendo que o valor não foi calculado.
        if (vivo) setSemEstimativa(true);
      });
    return () => {
      vivo = false;
    };
  }, [pedido]);

  if (!pedido) return null;

  const responder = (ok: boolean) => {
    // Sem opções na tela (estimativa falhou ou a ação não gera peça), não vai opção nenhuma:
    // o servidor usa o modelo de sempre.
    pedido.resolve(ok ? { ok: true, ...(choice ? { artistChoice: choice } : {}) } : { ok: false });
    proximo();
  };

  const principal = estimates?.[0];
  const extras = estimates?.slice(1) ?? [];
  const porReferencia = estimates?.some((e) => e.basis === 'referencia');

  return (
    <Modal
      onClose={() => responder(false)}
      role="alertdialog"
      ariaLabelledBy="native-ai-title"
      overlayClassName={styles.overlay}
      contentClassName={styles.card}
    >
      <h2 id="native-ai-title" className={styles.title}>Usar a IA do Designer nesta ação?</h2>
      <p className={styles.text}>
        Ela tem custo e só roda quando você ativa. O gasto vai para a conta de IA do projeto.
      </p>

      <div className={styles.costs} aria-live="polite">
        {!estimates && !semEstimativa && <span className={styles.muted}>Calculando a expectativa de gasto…</span>}
        {semEstimativa && (
          <span className={styles.warn}>Não foi possível calcular a expectativa de gasto agora.</span>
        )}
        {principal && (
          <div className={styles.row}>
            <span>{principal.label}</span>
            <strong>cerca de {formatNativeAiCost(principal)}</strong>
          </div>
        )}
        {extras.map((e) => (
          <div key={e.feature} className={styles.row}>
            <span>{e.feature === 'pipeline' ? 'Se esta mensagem gerar a peça' : e.label}</span>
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
        <fieldset className={styles.models} disabled={artist.locked}>
          <legend className={styles.modelsTitle}>Modelo da arte</legend>
          {artist.options.map((o) => (
            <label key={o.choice} className={styles.model} data-checked={choice === o.choice || undefined}>
              <input
                type="radio"
                name="native-ai-artist"
                className={styles.radio}
                checked={choice === o.choice}
                onChange={() => setChoice(o.choice)}
              />
              <span className={styles.modelName}>
                {o.label}
                {/* Na pausa não há o que decidir: a marca de recomendado só confundiria. */}
                {!artist.locked && o.choice === artist.recommended && <span className={styles.tag}>Recomendado</span>}
                <span className={styles.modelNote}>{o.note}</span>
              </span>
            </label>
          ))}
          <span className={styles.muted}>
            {artist.locked
              ? 'Esta peça já começou neste modelo. A continuação usa o mesmo, para os slides não destoarem.'
              : artist.reason}
          </span>
        </fieldset>
      )}

      <div className={styles.actions}>
        {/* O foco começa em "Não usar": um Enter repetido por engano nunca ativa um gasto. */}
        <button type="button" className={styles.secondary} onClick={() => responder(false)} autoFocus>
          Não usar
        </button>
        <button type="button" className={styles.primary} onClick={() => responder(true)}>
          Ativar e continuar
        </button>
      </div>
    </Modal>
  );
}
