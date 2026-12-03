'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Modal from '@/components/ui/Modal';
import { api } from '@/lib/api/client';
import {
  formatNativeAiCost,
  registerNativeAiAsk,
  type NativeAiEstimate,
  type NativeAiFeature,
} from '@/lib/api/nativeAi';
import styles from './NativeAiGate.module.css';

interface Pedido {
  features: NativeAiFeature[];
  resolve: (ok: boolean) => void;
}

interface EstimateResponse {
  required: boolean;
  estimates: NativeAiEstimate[];
}

/**
 * Janela única que pergunta antes de QUALQUER uso da IA nativa: mostra quanto a ação deve custar
 * e só segue com o "sim". Fica montada no AppShell; quem dispara a ação chama confirmNativeAi().
 */
export default function NativeAiGate() {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [estimates, setEstimates] = useState<NativeAiEstimate[] | null>(null);
  const [semEstimativa, setSemEstimativa] = useState(false);
  const fila = useRef<Pedido[]>([]);

  const proximo = useCallback(() => {
    const p = fila.current.shift() ?? null;
    setEstimates(null);
    setSemEstimativa(false);
    setPedido(p);
  }, []);

  useEffect(
    () =>
      registerNativeAiAsk(
        (features) =>
          new Promise<boolean>((resolve) => {
            fila.current.push({ features, resolve });
            setPedido((atual) => {
              if (atual) return atual; // já há uma pergunta na tela: esta espera a vez
              return fila.current.shift() ?? null;
            });
          }),
      ),
    [],
  );

  // Quem fechar a tela com uma pergunta aberta não ativou nada.
  useEffect(
    () => () => {
      fila.current.forEach((p) => p.resolve(false));
      fila.current = [];
    },
    [],
  );

  useEffect(() => {
    if (!pedido) return;
    let vivo = true;
    api
      .get<EstimateResponse>(`/ai/native/estimate?features=${encodeURIComponent(pedido.features.join(','))}`)
      .then((r) => {
        if (vivo) setEstimates(r?.estimates ?? []);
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
    pedido.resolve(ok);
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
