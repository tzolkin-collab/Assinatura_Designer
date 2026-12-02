'use client';

// Casca de apresentação pública (Fase 5, Fatia 1 — navegação; Fatia 2 — palco ao
// vivo). Reaproveita o HtmlSlideRenderer tal como é: o conteúdo de cada slide já
// é o HTML/CSS estático sanitizado de sempre, sem nenhuma mudança no
// gerador/sanitizador pra esta fatia. A "interatividade" aqui é navegação —
// botões, teclado, autoplay, tela cheia — construída uma vez em React, nunca JS
// gerado pela IA.
//
// Menu num canto (em vez de barra ocupando a largura toda): numa apresentação
// ao vivo a tela do apresentador costuma ser ESPELHADA pro projetor/TV — tudo
// que aparece nela, a plateia vê junto, em tempo real. Uma barra full-width
// clicável parece "chrome de app" mesmo em tela cheia; um menu discreto no
// canto some no fundo escuro quando não está em uso.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Check, ChevronLeft, ChevronRight, Clapperboard, Copy, Film, Loader2,
  Maximize, Maximize2, MessageCircle, Minimize, Pause, Play, RotateCcw, Send, Share2, Sparkles, X,
} from 'lucide-react';
import type { HtmlDesignPostContent } from '@/lib/design/content';
import {
  DEFAULT_INSTAGRAM_REEL_MOTION,
  DEFAULT_PRESENTATION_MOTION,
  MOTION_PRESETS,
  MOTION_PRESET_IDS,
  MotionStage,
  SLIDE_TRANSITION_TYPES,
  exportAnimatedDeckToWebm,
  normalizeMotionConfig,
  type DeckMotionConfig,
  type MotionPresetId,
  type MotionSpeed,
  type SlideTransitionType,
} from '@/lib/motion';
import {
  fetchPresentationChat,
  submitPresentationQuestion,
  togglePresentationChat,
  type HostingConfig,
  type PresentationChatMessage,
} from '@/lib/design/presentationHosting';
import { API_BASE, getApiErrorMessage } from '@/lib/api/client';
import dynamic from 'next/dynamic';
import styles from './PresentationViewer.module.css';
import LiveDeckPlayer, { type LiveDeckHandle } from '@/components/live-deck/LiveDeckPlayer';
import { normalizeLiveDeck } from '@/lib/live-deck/spec';

const RemotionDeckPlayer = dynamic(
  () => import('@/lib/motion/engines/remotionStudio').then((mod) => mod.RemotionDeckPlayer),
  { ssr: false },
);

const AUTOPLAY_INTERVAL_MS = 6000;

const TRANSITION_LABELS: Record<SlideTransitionType, string> = {
  none: 'Corte',
  fade: 'Fade',
  slide: 'Slide',
  zoom: 'Zoom',
  wipe: 'Wipe',
  'deck-spring': 'Mola',
};

const emptySubscribe = () => () => {};
const getWindowHref = () => window.location.href;
const getServerHref = () => '';

export interface PresentationViewerProps {
  name: string | null;
  content: HtmlDesignPostContent;
  hostingConfig: HostingConfig;
  /** Slug público — necessário só pro compartilhar/QR e pro chat ao vivo. */
  slug?: string;
  /** true quando quem abriu é o próprio designer logado, dono da marca. */
  isOwner?: boolean;
  /** Só vem quando isOwner — precisa pra ligar/desligar o chat. */
  postId?: string;
  chatEnabledInitial?: boolean;
}

/** Fecha um popover ancorado a um botão sem fechar no MESMO clique que abriu —
 *  o popover nasce por cima de onde o dedo/mouse está, então um listener
 *  síncrono capturaria o próprio clique de abertura. Um tick de atraso resolve.
 *  Recebe o setState direto (estável entre renders) em vez de um callback
 *  inline, senão o efeito reagendaria o listener a cada re-render do pai. */
function useCloseOnOutsideClick(open: boolean, setOpen: (v: boolean) => void) {
  useEffect(() => {
    if (!open) return;
    function onPointerDown() { setOpen(false); }
    const t = setTimeout(() => document.addEventListener('pointerdown', onPointerDown, { once: true }), 0);
    return () => { clearTimeout(t); document.removeEventListener('pointerdown', onPointerDown); };
  }, [open, setOpen]);
}

export default function PresentationViewer({
  name, content, hostingConfig, slug, isOwner, postId, chatEnabledInitial,
}: PresentationViewerProps) {
  const slideCount = content.slides?.length ?? 0;
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(!!hostingConfig.autoplay);
  const [fullscreen, setFullscreen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  // ── Compartilhar (link + QR) — pego de DENTRO da apresentação em execução,
  // igual ao Meet: você abre a call e só então pega o link pra convidar, em vez
  // de caçar numa tela de config separada. Só o autor vê este botão. ──────────
  const [shareOpen, setShareOpen] = useState(false);
  const shareUrl = useSyncExternalStore(emptySubscribe, getWindowHref, getServerHref);
  const [shareQr, setShareQr] = useState<string | null>(null);
  const [shareCopiado, setShareCopiado] = useState(false);
  const [qrExpanded, setQrExpanded] = useState(false);

  // Menu do canto some fora da tela e só entra quando o mouse chega perto da
  // borda esquerda (igual à Sidebar do app) — mas continua visível enquanto um
  // popover dele estiver aberto, mesmo que o mouse se afaste pra apontar pro
  // slide (senão o popover sumiria com o menu no meio da leitura). Ver
  // `menuVisible` mais abaixo, depois que `chatPanelOpen` existe.
  const [zoneHover, setZoneHover] = useState(false);

  useEffect(() => {
    if (!shareOpen || !shareUrl) return;
    let cancelled = false;
    import('qrcode').then(({ default: QRCode }) =>
      QRCode.toDataURL(shareUrl, { margin: 1, width: 480 }),
    ).then((dataUrl) => { if (!cancelled) setShareQr(dataUrl); })
      .catch(() => { if (!cancelled) setShareQr(null); });
    return () => { cancelled = true; };
  }, [shareOpen, shareUrl]);

  const handleCopyShareUrl = () => {
    navigator.clipboard?.writeText(shareUrl).then(() => {
      setShareCopiado(true);
      setTimeout(() => setShareCopiado(false), 1500);
    }).catch(() => {});
  };

  const shareWrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!shareOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (shareWrapRef.current && !shareWrapRef.current.contains(e.target as Node)) setShareOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [shareOpen]);

  useCloseOnOutsideClick(qrExpanded, setQrExpanded);

  // ── Motion / Vídeo Remotion ───────────────────────────────────────────────
  const defaultFallbackMotion = content.format === 'reel'
    ? DEFAULT_INSTAGRAM_REEL_MOTION
    : DEFAULT_PRESENTATION_MOTION;
  const baseMotion = useMemo(
    () => normalizeMotionConfig(hostingConfig.motion ?? content.motion, defaultFallbackMotion),
    [hostingConfig.motion, content.motion, defaultFallbackMotion],
  );
  const [motionOverride, setMotionOverride] = useState<DeckMotionConfig | null>(null);
  const effectiveMotion = motionOverride ?? baseMotion;
  const [motionPanelOpen, setMotionPanelOpen] = useState(false);
  const [videoMode, setVideoMode] = useState(false);
  const [replayKey, setReplayKey] = useState(0);
  const [exportingVideo, setExportingVideo] = useState(false);
  const motionWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!motionPanelOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (motionWrapRef.current && !motionWrapRef.current.contains(e.target as Node)) {
        setMotionPanelOpen(false);
      }
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [motionPanelOpen]);

  // ── Chat de perguntas da plateia — efêmero, opt-in pelo palestrante. Some da
  // interface da plateia inteiramente quando desligado (nunca um campo vazio
  // "esperando" pra ninguém usar). ─────────────────────────────────────────────
  const [chatEnabled, setChatEnabled] = useState(!!chatEnabledInitial);
  const [chatMessages, setChatMessages] = useState<PresentationChatMessage[]>([]);
  const [chatPanelOpen, setChatPanelOpen] = useState(false);
  const menuVisible = zoneHover || shareOpen || chatPanelOpen || motionPanelOpen;
  const [seenCount, setSeenCount] = useState(0);
  const [togglingChat, setTogglingChat] = useState(false);
  const [questionText, setQuestionText] = useState('');
  const [questionSending, setQuestionSending] = useState(false);
  const [questionSent, setQuestionSent] = useState(false);
  const [questionErro, setQuestionErro] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    // Busca o estado inicial e histórico de mensagens
    fetchPresentationChat(slug).then((state) => {
      if (cancelled) return;
      setChatEnabled(state.enabled);
      if (isOwner) setChatMessages(state.messages);
    }).catch(() => {});

    // Conecta ao fluxo de eventos em tempo real (SSE) sobre HTTP
    let es: EventSource | null = null;
    try {
      es = new EventSource(`${API_BASE}/public/presentations/${encodeURIComponent(slug)}/events`);

      es.addEventListener('new_message', (evt: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(evt.data);
          if (payload.message) {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === payload.message.id)) return prev;
              return [...prev, payload.message];
            });
          }
        } catch {}
      });

      es.addEventListener('chat_toggle', (evt: MessageEvent) => {
        if (cancelled) return;
        try {
          const payload = JSON.parse(evt.data);
          setChatEnabled(!!payload.enabled);
        } catch {}
      });
    } catch {}

    return () => {
      cancelled = true;
      es?.close();
    };
  }, [slug, isOwner]);


  const unreadCount = Math.max(0, chatMessages.length - seenCount);

  const handleOpenChatPanel = () => {
    setChatPanelOpen((o) => !o);
    setSeenCount(chatMessages.length);
  };

  const handleToggleChat = async () => {
    if (!postId) return;
    setTogglingChat(true);
    try {
      const { enabled } = await togglePresentationChat(postId, !chatEnabled);
      setChatEnabled(enabled);
    } catch {
      // Falha silenciosa aqui é aceitável — o próximo polling (3s) corrige
      // sozinho o estado exibido se o toggle não tiver realmente aplicado.
    } finally {
      setTogglingChat(false);
    }
  };

  const handleSubmitQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || !questionText.trim()) return;
    setQuestionSending(true);
    setQuestionErro(null);
    try {
      await submitPresentationQuestion(slug, questionText.trim());
      setQuestionText('');
      setQuestionSent(true);
      setTimeout(() => setQuestionSent(false), 2500);
    } catch (err) {
      setQuestionErro(getApiErrorMessage(err, 'Não foi possível enviar.'));
    } finally {
      setQuestionSending(false);
    }
  };

  const chatWrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!chatPanelOpen) return;
    function onPointerDown(e: PointerEvent) {
      if (chatWrapRef.current && !chatWrapRef.current.contains(e.target as Node)) setChatPanelOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [chatPanelOpen]);

  // ── Navegação ────────────────────────────────────────────────────────────
  const safeIndex = Math.min(Math.max(index, 0), Math.max(0, slideCount - 1));

  const goTo = useCallback((i: number) => {
    setIndex(Math.min(Math.max(i, 0), Math.max(0, slideCount - 1)));
  }, [slideCount]);

  // Peça com roteiro de movimento (`content.live`) apresenta no player ao vivo: ele tem builds por
  // clique e transições entre slides, então avançar/voltar passa a ser comando para ele.
  const liveDeck = useMemo(
    () => normalizeLiveDeck((content as unknown as Record<string, unknown>).live, slideCount),
    [content, slideCount],
  );
  const liveRef = useRef<LiveDeckHandle>(null);
  const usingLive = !!liveDeck && !videoMode;
  const next = useCallback(
    () => (usingLive ? liveRef.current?.next() : goTo(safeIndex + 1)),
    [usingLive, goTo, safeIndex],
  );
  const prev = useCallback(
    () => (usingLive ? liveRef.current?.prev() : goTo(safeIndex - 1)),
    [usingLive, goTo, safeIndex],
  );

  // Foco inicial no container: sem isto, o primeiro Tab/clique tende a focar o
  // iframe do slide (documento separado) e os atalhos de teclado abaixo nunca
  // mais recebem evento nenhum no window pai.
  useEffect(() => {
    rootRef.current?.focus();
  }, []);

  // Atalhos de teclado — seta/espaço avança, seta esquerda volta, F alterna tela cheia.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const isEditable =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditable) return;

      if (e.key === 'Escape' && qrExpanded) { e.preventDefault(); setQrExpanded(false); return; }
      if (qrExpanded) return; // QR ampliado ocupa a tela — não navega slide por baixo.
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); prev(); }
      else if (e.key.toLowerCase() === 'f') { e.preventDefault(); toggleFullscreen(); }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [next, prev, qrExpanded]);

  // Autoplay: para sozinho no último slide (não faz loop — evitar surpresa numa
  // apresentação institucional que "recomeça sozinha" sem avisar).
  const autoplayMs = Math.max(1500, Math.round((effectiveMotion.slideDurationSec || 6) * 1000)) || AUTOPLAY_INTERVAL_MS;
  useEffect(() => {
    if (!playing || videoMode) return;
    const t = setTimeout(() => {
      if (safeIndex >= slideCount - 1) setPlaying(false);
      else next();
    }, safeIndex >= slideCount - 1 ? 0 : autoplayMs);
    return () => clearTimeout(t);
  }, [playing, videoMode, safeIndex, slideCount, next, autoplayMs]);

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      rootRef.current?.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  useEffect(() => {
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  if (slideCount === 0) {
    return (
      <div className={styles.empty}>
        <p>Esta apresentação ainda não tem slides.</p>
      </div>
    );
  }

  const showChatIcon = isOwner || chatEnabled;

  const handleExportVideo = async () => {
    if (!postId || exportingVideo) return;
    setExportingVideo(true);
    try {
      await exportAnimatedDeckToWebm({
        postId,
        content,
        motion: effectiveMotion,
        fileNameBase: name ?? undefined,
      });
    } catch {
      // Silencioso no palco ao vivo; export completo com detalhe fica no Editor.
    } finally {
      setExportingVideo(false);
    }
  };

  return (
    <div className={styles.root} ref={rootRef} tabIndex={-1}>
      <div className={styles.stage}>
        {videoMode ? (
          <div className={styles.remotionWrap}>
            <RemotionDeckPlayer
              content={content}
              motion={effectiveMotion}
              brandName={name ?? undefined}
              autoPlay
              loop
            />
          </div>
        ) : liveDeck ? (
          <LiveDeckPlayer
            ref={liveRef}
            source={content}
            live={liveDeck}
            title={name ?? undefined}
            onState={(st) => setIndex(st.slide - 1)}
            onFullscreen={toggleFullscreen}
          />
        ) : (
          <MotionStage
            content={content}
            activeSlide={safeIndex}
            motionConfig={effectiveMotion}
            onNext={next}
            onPrev={prev}
            replayKey={replayKey}
            showCounter={hostingConfig.showCounter !== false}
            showProgressBar
            onStageClick={() => rootRef.current?.focus()}
          />
        )}

        {/* Setas discretas nas bordas para navegação rápida com mouse */}
        {!videoMode && slideCount > 1 && (
          <>
            {safeIndex > 0 && (
              <button
                type="button"
                className={[styles.edgeNavBtn, styles.edgeNavPrev].join(' ')}
                onClick={(e) => { e.stopPropagation(); prev(); rootRef.current?.focus(); }}
                aria-label="Slide anterior"
              >
                <ChevronLeft size={18} />
              </button>
            )}
            {safeIndex < slideCount - 1 && (
              <button
                type="button"
                className={[styles.edgeNavBtn, styles.edgeNavNext].join(' ')}
                onClick={(e) => { e.stopPropagation(); next(); rootRef.current?.focus(); }}
                aria-label="Próximo slide"
              >
                <ChevronRight size={18} />
              </button>
            )}
          </>
        )}

        {/* Zona de hover — invisível, só existe pra detectar "mouse perto da
            borda esquerda" numa faixa mais larga que o menu em si (senão fica
            difícil de "encontrar" o menu escondido). */}
        <div
          className={styles.cornerMenuZone}
          onMouseEnter={() => setZoneHover(true)}
          onMouseLeave={() => setZoneHover(false)}
          onClick={() => rootRef.current?.focus()}
        >
        {/* Menu do canto — some fora da tela por padrão (ver comentário no topo do arquivo). */}
        <div className={[styles.cornerMenu, menuVisible ? styles.cornerMenuVisible : ''].join(' ')}>
          <button
            type="button"
            className={styles.cornerBtn}
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pausar apresentação automática' : 'Reproduzir apresentação automática'}
            title={playing ? 'Pausar' : 'Reproduzir automaticamente'}
          >
            {playing ? <Pause size={16} /> : <Play size={16} />}
          </button>

          <button
            type="button"
            className={styles.cornerBtn}
            onClick={toggleFullscreen}
            aria-label={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            title={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          >
            {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>

          <div className={styles.cornerItemWrap} ref={motionWrapRef}>
            <button
              type="button"
              className={[styles.cornerBtn, (motionPanelOpen || videoMode) ? styles.cornerBtnActive : ''].join(' ')}
              onClick={() => setMotionPanelOpen((o) => !o)}
              aria-label="Animação e vídeo"
              title="Animação e vídeo"
            >
              <Sparkles size={16} />
            </button>

            {motionPanelOpen && (
              <div className={styles.sidePopover}>
                <div className={styles.motionPopHeader}>
                  <span className={styles.sidePopoverTitle}>Animação ao vivo</span>
                  <button
                    type="button"
                    className={styles.motionReplayBtn}
                    onClick={() => setReplayKey((k) => k + 1)}
                    title="Reproduzir entrada deste slide"
                  >
                    <RotateCcw size={12} /> Replay
                  </button>
                </div>

                <div className={styles.motionSelectRow}>
                  <label className={styles.motionLabel}>
                    Estilo
                    <select
                      className={styles.motionSelect}
                      value={effectiveMotion.preset}
                      onChange={(e) => setMotionOverride({ ...effectiveMotion, preset: e.target.value as MotionPresetId })}
                    >
                      {MOTION_PRESET_IDS.map((id) => (
                        <option key={id} value={id}>{MOTION_PRESETS[id].label}</option>
                      ))}
                    </select>
                  </label>
                  <label className={styles.motionLabel}>
                    Transição
                    <select
                      className={styles.motionSelect}
                      value={effectiveMotion.transition}
                      onChange={(e) => setMotionOverride({ ...effectiveMotion, transition: e.target.value as SlideTransitionType })}
                    >
                      {SLIDE_TRANSITION_TYPES.map((t) => (
                        <option key={t} value={t}>{TRANSITION_LABELS[t]}</option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className={styles.motionSpeedRow}>
                  {(['slow', 'normal', 'fast'] as MotionSpeed[]).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      className={[styles.motionSpeedBtn, effectiveMotion.speed === spd ? styles.motionSpeedBtnOn : ''].join(' ')}
                      onClick={() => setMotionOverride({ ...effectiveMotion, speed: spd })}
                    >
                      {spd === 'slow' ? 'Lenta' : spd === 'normal' ? 'Normal' : 'Rápida'}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  className={[styles.motionActionBtn, videoMode ? styles.motionActionBtnOn : ''].join(' ')}
                  onClick={() => setVideoMode((v) => !v)}
                >
                  <Clapperboard size={13} />
                  {videoMode ? 'Voltar para slides interativos' : 'Assistir no Player Remotion'}
                </button>

                {isOwner && postId && (
                  <button
                    type="button"
                    className={styles.motionActionBtn}
                    onClick={() => void handleExportVideo()}
                    disabled={exportingVideo}
                  >
                    {exportingVideo ? <Loader2 size={13} className={styles.spinIcon} /> : <Film size={13} />}
                    {exportingVideo ? 'Exportando vídeo…' : 'Baixar Vídeo (WebM)'}
                  </button>
                )}
              </div>
            )}
          </div>

          {isOwner && (
            <div className={styles.cornerItemWrap} ref={shareWrapRef}>
              <button
                type="button"
                className={styles.cornerBtn}
                onClick={() => setShareOpen((o) => !o)}
                aria-label="Compartilhar"
                title="Compartilhar"
              >
                <Share2 size={16} />
              </button>

              {shareOpen && (
                <div className={styles.sidePopover}>
                  <span className={styles.sidePopoverTitle}>Convidar pra esta apresentação</span>
                  <div className={styles.shareUrlRow}>
                    <span className={styles.shareUrlText}>{shareUrl}</span>
                    <button type="button" className={styles.shareCopyBtn} onClick={handleCopyShareUrl} title="Copiar link">
                      {shareCopiado ? <Check size={13} /> : <Copy size={13} />}
                    </button>
                  </div>
                  {shareQr && (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={shareQr} alt="QR code desta apresentação" width={144} height={144} className={styles.shareQrImage} />
                      <button type="button" className={styles.shareExpandBtn} onClick={() => { setQrExpanded(true); setShareOpen(false); }}>
                        <Maximize2 size={13} /> Ampliar QR pra plateia
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {showChatIcon && (
            <div className={styles.cornerItemWrap} ref={chatWrapRef}>
              <button
                type="button"
                className={styles.cornerBtn}
                onClick={handleOpenChatPanel}
                aria-label="Perguntas da plateia"
                title="Perguntas da plateia"
              >
                <MessageCircle size={16} />
                {isOwner && unreadCount > 0 && <span className={styles.chatBadge}>{unreadCount > 9 ? '9+' : unreadCount}</span>}
              </button>

              {chatPanelOpen && (
                <div className={styles.sidePopover}>
                  {isOwner ? (
                    <>
                      <div className={styles.chatToggleRow}>
                        <span className={styles.sidePopoverTitle}>Perguntas da plateia</span>
                        <button
                          type="button"
                          className={[styles.chatSwitch, chatEnabled ? styles.chatSwitchOn : ''].join(' ')}
                          onClick={handleToggleChat}
                          disabled={togglingChat}
                          role="switch"
                          aria-checked={chatEnabled}
                          aria-label={chatEnabled ? 'Desativar perguntas' : 'Ativar perguntas'}
                        >
                          <span className={styles.chatSwitchKnob} />
                        </button>
                      </div>
                      <p className={styles.chatHint}>
                        {chatEnabled ? 'Ativado — a plateia pode mandar perguntas.' : 'Desativado — ninguém vê a caixa de pergunta.'}
                      </p>
                      <div className={styles.chatMessages}>
                        {chatMessages.length === 0 ? (
                          <p className={styles.chatEmpty}>Nenhuma pergunta ainda.</p>
                        ) : (
                          [...chatMessages].reverse().map((m) => (
                            <div key={m.id} className={styles.chatMessage}>{m.text}</div>
                          ))
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <span className={styles.sidePopoverTitle}>Fazer uma pergunta</span>
                      <form onSubmit={handleSubmitQuestion} className={styles.chatForm}>
                        <textarea
                          className={styles.chatTextarea}
                          value={questionText}
                          onChange={(e) => setQuestionText(e.target.value)}
                          placeholder="Digite sua pergunta pro palestrante…"
                          maxLength={500}
                          rows={3}
                        />
                        {questionErro && <p className={styles.chatError}>{questionErro}</p>}
                        {questionSent && <p className={styles.chatSentHint}>Pergunta enviada!</p>}
                        <button type="submit" className={styles.chatSendBtn} disabled={questionSending || !questionText.trim()}>
                          <Send size={13} /> {questionSending ? 'Enviando…' : 'Enviar'}
                        </button>
                      </form>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        </div>
      </div>

      <footer className={styles.footer}>
        <span>{name ?? 'Apresentação'}</span>
        <span className={styles.brand}>Feito com Assinatura Designer</span>
      </footer>

      {qrExpanded && shareQr && (
        <div className={styles.qrFullscreen}>
          <button
            type="button"
            className={styles.qrFullscreenClose}
            onClick={(e) => { e.stopPropagation(); setQrExpanded(false); }}
            aria-label="Fechar"
          >
            <X size={20} />
          </button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shareQr} alt="QR code desta apresentação, ampliado" className={styles.qrFullscreenImage} />
          <span className={styles.qrFullscreenUrl}>{shareUrl}</span>
        </div>
      )}
    </div>
  );
}
