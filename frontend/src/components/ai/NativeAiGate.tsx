'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Modal from '@/components/ui/Modal';
import { api } from '@/lib/api/client';
import {
  nativeAiEstimateQuery,
  registerNativeAiAsk,
  type ArtistAdvice,
  type ArtistChoice,
  type NativeAiAnswer,
  type NativeAiEstimate,
  type NativeAiFeature,
  type NativeAiPiece,
  type NativeAiScope,
} from '@/lib/api/nativeAi';
import NativeAiPrompt, { NATIVE_AI_TITLE_ID } from './NativeAiPrompt';
import styles from './NativeAiGate.module.css';

interface Pedido {
  features: NativeAiFeature[];
  piece?: NativeAiPiece;
  scope: NativeAiScope;
  resolve: (answer: NativeAiAnswer) => void;
}

interface EstimateResponse {
  required: boolean;
  estimates: NativeAiEstimate[];
  artist?: ArtistAdvice;
}

/**
 * Janela única que pergunta antes de usar a IA nativa: mostra quanto a ação deve custar e só segue
 * com o "sim". Fica montada no AppShell; quem dispara a ação chama confirmNativeAi() (vale para a
 * ação) ou confirmNativeAiForConversation() (vale para a conversa inteira da Fábrica).
 *
 * Na conversa, mostra também os modelos da arte, com o recomendado para a peça já marcado e o
 * motivo. A opção marcada volta junto com o "sim". Como a janela abre uma vez por conversa, trocar
 * o modelo depois fica no controle "IA ativa" (NativeAiConversationControl).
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
        (features, piece, scope = 'acao') =>
          new Promise<NativeAiAnswer>((resolve) => {
            fila.current.push({ features, piece, scope, resolve });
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

  return (
    <Modal
      onClose={() => responder(false)}
      role="alertdialog"
      ariaLabelledBy={NATIVE_AI_TITLE_ID}
      overlayClassName={styles.overlay}
      contentClassName={styles.card}
    >
      <NativeAiPrompt
        scope={pedido.scope}
        estimates={estimates}
        semEstimativa={semEstimativa}
        artist={artist}
        choice={choice}
        onChoice={setChoice}
        onAnswer={responder}
      />
    </Modal>
  );
}
