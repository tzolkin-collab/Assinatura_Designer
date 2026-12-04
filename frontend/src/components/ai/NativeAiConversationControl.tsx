'use client';

import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ChevronDown } from 'lucide-react';
import { api } from '@/lib/api/client';
import { nativeAiEstimateQuery, type ArtistAdvice, type ArtistChoice } from '@/lib/api/nativeAi';
import {
  conversationAiSnapshot,
  deactivateConversationAi,
  parseConversationAi,
  setConversationArtistChoice,
  subscribeConversationAi,
} from '@/lib/api/nativeAiConversation';
import ArtistModelPicker from './ArtistModelPicker';
import styles from './NativeAiConversationControl.module.css';

interface Props {
  sessionId: string | null;
  /** Formato marcado na barra de formatos, no vocabulário do servidor. Serve para recomendar o modelo. */
  format?: string | null;
}

/**
 * "IA ativa", ao lado do campo de mensagem. Existe enquanto a conversa tem a IA do Designer ativada
 * (a janela abre uma vez por conversa): mostra que ela está ligada, qual modelo faz a arte, deixa
 * trocar o modelo, com o recomendado para a peça do momento, e desliga.
 *
 * Desligar não para o que já está rodando: vale para as próximas mensagens, que voltam a perguntar.
 */
export default function NativeAiConversationControl({ sessionId, format }: Props) {
  // No servidor e na hidratação vale "não ativada": a ativação mora no sessionStorage da aba.
  const raw = useSyncExternalStore(
    subscribeConversationAi,
    () => conversationAiSnapshot(sessionId),
    () => null,
  );
  const ativa = useMemo(() => parseConversationAi(raw), [raw]);

  const [aberto, setAberto] = useState(false);
  const [advice, setAdvice] = useState<ArtistAdvice | null>(null);
  const [falhou, setFalhou] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const botaoRef = useRef<HTMLButtonElement>(null);
  const painelRef = useRef<HTMLDivElement>(null);
  const painelId = useId();
  const ligada = Boolean(ativa && sessionId);

  // Os nomes dos modelos e a recomendação vêm do servidor, para a peça desta conversa no formato
  // marcado agora. Só enquanto a IA está ativa: conversa desligada não consulta nada.
  useEffect(() => {
    if (!ligada || !sessionId) return;
    let vivo = true;
    api
      .get<{ artist?: ArtistAdvice }>(`/ai/native/estimate?${nativeAiEstimateQuery(['pipeline'], { sessionId, format })}`)
      .then((r) => {
        if (!vivo) return;
        setAdvice(r?.artist ?? null);
        setFalhou(!r?.artist);
      })
      .catch(() => {
        if (vivo) setFalhou(true);
      });
    return () => {
      vivo = false;
    };
  }, [ligada, sessionId, format]);

  // O painel nasce sobre o botão, mas a coluna do chat corta o que passa da borda (overflow hidden).
  // Ao abrir, ele cabe na largura dessa área e anda para dentro dela o quanto for preciso.
  useLayoutEffect(() => {
    const painel = painelRef.current;
    if (!aberto || !painel) return;
    let area: HTMLElement | null = painel.parentElement;
    while (area && getComputedStyle(area).overflowX === 'visible') area = area.parentElement;
    const limites = (area ?? document.documentElement).getBoundingClientRect();
    const margem = 8;
    painel.style.transform = '';
    painel.style.maxWidth = Math.max(0, limites.width - 2 * margem) + 'px';
    const r = painel.getBoundingClientRect();
    let dx = 0;
    if (r.right > limites.right - margem) dx = limites.right - margem - r.right;
    if (r.left + dx < limites.left + margem) dx = limites.left + margem - r.left;
    if (dx) painel.style.transform = 'translateX(' + Math.round(dx) + 'px)';
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAberto(false);
        botaoRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [aberto]);

  if (!ativa || !sessionId) return null;

  // O modelo que a próxima geração usa: na pausa, o da peça; senão o escolhido; sem escolha, o padrão.
  const atual: ArtistChoice = advice?.locked ? advice.selected : (ativa.artistChoice ?? 'padrao');
  const nomeAtual = advice?.options.find((o) => o.choice === atual)?.label;

  const desligar = () => {
    deactivateConversationAi(sessionId);
    setAberto(false);
  };

  return (
    <div ref={boxRef} className={styles.box}>
      <button
        ref={botaoRef}
        type="button"
        className={styles.pill}
        onClick={() => setAberto((v) => !v)}
        aria-expanded={aberto}
        aria-controls={painelId}
        aria-label={`IA do Designer ativa nesta conversa${nomeAtual ? `, arte no ${nomeAtual}` : ''}. Abrir opções`}
      >
        <span className={styles.dot} aria-hidden="true" />
        <span className={styles.on}>IA ativa</span>
        {nomeAtual && <span className={styles.model}>{nomeAtual}</span>}
        <ChevronDown size={14} strokeWidth={1.8} aria-hidden="true" />
      </button>

      {aberto && (
        <div ref={painelRef} id={painelId} role="dialog" aria-label="IA do Designer nesta conversa" className={styles.panel}>
          <p className={styles.title}>IA do Designer ativa nesta conversa</p>
          <p className={styles.text}>
            As mensagens desta conversa seguem sem perguntar. O gasto vai para a conta de IA do projeto.
          </p>

          {advice ? (
            <ArtistModelPicker
              advice={advice}
              value={atual}
              onChange={(c) => setConversationArtistChoice(sessionId, c)}
              name={`conversa-ia-artist-${painelId}`}
              footnote="Vale para a próxima peça desta conversa."
            />
          ) : (
            <p className={styles.text}>
              {falhou ? 'Não foi possível carregar os modelos agora.' : 'Carregando os modelos…'}
            </p>
          )}

          <button type="button" className={styles.off} onClick={desligar}>
            Desligar a IA nesta conversa
          </button>
          <p className={styles.hint}>A próxima mensagem volta a perguntar. O que já está rodando continua.</p>
        </div>
      )}
    </div>
  );
}
