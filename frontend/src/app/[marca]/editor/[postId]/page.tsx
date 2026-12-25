'use client';

// O editor, reescrito slim (2026-07-18) — de 1.800 para ~400 linhas.
//
// A decisão de produto mudou o trabalho desta página: a edição fina é no CANVA
// (via PPTX) e pelo CHAT; aqui fica o essencial sobre o ÚNICO formato do
// produto (html-design): ver o deck, editar com IA, editar o CÓDIGO do slide
// (a mesma primitiva sanitizada que a IA usa), restaurar versões e baixar.
//
// Os ramos ancestrais (modelo Layer/CanvasEditor: 0 posts no banco; editor IR:
// posts migrados para html-design em 2026-07-18) foram removidos — o histórico
// vive no git e nos PostVersions.

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft, ArrowLeftToLine, ArrowRightToLine, Check, ChevronDown, ChevronLeft, ChevronRight, Clapperboard, Clock, Copy,
  CopyPlus, Crosshair, Download, Film, History, ImagePlus, Loader2, MessageSquareText, Play, Presentation, Redo2,
  RotateCcw, Send, Smartphone, Sparkles, Trash2, Undo2, X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { api, getApiErrorMessage, isNativeAiDeclined } from '@/lib/api/client';
import Button from '@/components/ui/Button';
import styles from './editorPost.module.css';
import HtmlSlideRenderer from '@/components/design-document/HtmlSlideRenderer';
import SlideThumb from '@/components/design-document/SlideThumb';
import SlideCodeEditor, { type SlideCode } from '@/components/design-document/SlideCodeEditor';
import PhotoSlotsPanel from '@/components/design-document/PhotoSlotsPanel';
import GenerationCostChip from '@/components/generation-cost/GenerationCostChip';
import MotionPanel from '@/components/motion/MotionPanel';
import LiveMotionPanel from '@/components/motion/LiveMotionPanel';
import { TEXT_EDITED_MESSAGE, type SlideTextEditedData } from '@/components/design-document/slideTextEditScript';
import {
  EMPTY_HISTORY, focusAfter, inverseOf, pushEntry, takeRedo, takeUndo,
  type EditHistory, type HistoryEntry, type StructureOp,
} from '@/lib/design/editHistory';
import { sameLive } from '@/lib/live-deck/edit';
import { showToast } from '@/components/ui/AppFeedbackProvider';
import LiveDeckPlayer, { type LiveDeckHandle } from '@/components/live-deck/LiveDeckPlayer';
import { normalizeLiveDeck, type LiveDeck } from '@/lib/live-deck/spec';
import { baixarSlide, exportarDeck, type DeckFileFormat } from '@/lib/design/deckFile';
import { exportPostToCanva } from '@/lib/api/canvaExport';
import { entregarOuConfirmarRascunho, readFinalGate } from '@/lib/design/finalGate';
import { publishPost, unpublishPost } from '@/lib/design/presentationHosting';
import { PublicHostingModal } from '@/components/shared/PublicHostingPanel';
import type { HtmlDesignPostContent } from '@/types';
import {
  DEFAULT_INSTAGRAM_REEL_MOTION,
  DEFAULT_PRESENTATION_MOTION,
  MotionStage,
  exportAnimatedDeckToWebm,
  normalizeMotionConfig,
  type DeckMotionConfig,
} from '@/lib/motion';

const InstagramPreviewFrame = dynamic(
  () => import('@/components/instagram/InstagramPreviewFrame'),
  { ssr: false },
);

const RemotionDeckPlayer = dynamic(
  () => import('@/lib/motion/engines/remotionStudio').then((mod) => mod.RemotionDeckPlayer),
  { ssr: false },
);

// ── Tipos ─────────────────────────────────────────────────────────────────────

interface HtmlContent {
  kind: 'html-design';
  version?: number;
  width?: number;
  height?: number;
  format?: string;
  fonts?: string[];
  fontFaces?: unknown;
  motion?: DeckMotionConfig;
  slides: SlideCode[];
  [key: string]: unknown;
}

interface Post {
  id: string;
  name?: string | null;
  type?: string;
  content: unknown;
  publicSlug?: string | null;
  publishedAt?: string | null;
}

type VersionSource = 'MANUAL' | 'EDITOR' | 'AI' | 'RESTORE';

interface PostVersion {
  id: string;
  label?: string | null;
  source: VersionSource;
  slideCount?: number;
  createdAt: string;
}

const VERSION_SOURCE_LABEL: Record<VersionSource, string> = {
  MANUAL: 'Manual',
  EDITOR: 'Editor',
  AI: 'IA',
  RESTORE: 'Restauração',
};

function isHtmlContent(c: unknown): c is HtmlContent {
  return !!c && typeof c === 'object' && (c as { kind?: string }).kind === 'html-design'
    && Array.isArray((c as { slides?: unknown[] }).slides);
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

type Painel = 'ia' | 'fotos' | 'animacao' | 'codigo' | 'versoes';
type StageMode = 'palco' | 'animado' | 'instagram' | 'video';

const TIPO_LABEL: Record<string, string> = {
  PRESENTATION: 'Apresentação',
  CAROUSEL: 'Carrossel',
  SINGLE_IMAGE: 'Imagem',
};

// Pedidos comuns, um toque: preenchem a caixa (não enviam), para a pessoa ajustar antes de aplicar.
const SUGESTOES: Array<{ label: string; texto: string }> = [
  { label: 'Título maior', texto: 'Deixa o título maior' },
  { label: 'Texto mais curto', texto: 'Resume o texto, mantendo só o essencial' },
  { label: 'Mais respiro', texto: 'Dá mais espaço entre os elementos e nas margens' },
  { label: 'Mais contraste', texto: 'Aumenta o contraste entre o texto e o fundo' },
  { label: 'Fundo na cor da marca', texto: 'Troca o fundo para a cor principal da marca' },
];

// ── Página ────────────────────────────────────────────────────────────────────

export default function EditorPage() {
  const params = useParams<{ marca: string; postId: string }>();
  const router = useRouter();
  const marca = params.marca;
  const postId = params.postId;

  const [post, setPost] = useState<Post | null>(null);
  const [content, setContent] = useState<HtmlContent | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [formatoLegado, setFormatoLegado] = useState(false);

  const [activeSlide, setActiveSlide] = useState(0);
  const [painel, setPainel] = useState<Painel>('ia');
  const [stageMode, setStageMode] = useState<StageMode>('palco');
  const [motionDraft, setMotionDraft] = useState<DeckMotionConfig>(DEFAULT_PRESENTATION_MOTION);
  const [motionReplayKey, setMotionReplayKey] = useState(0);
  const [savingMotion, setSavingMotion] = useState(false);
  const [motionSaved, setMotionSaved] = useState(false);

  // IA (mesmo endpoint do chat da Fábrica: editHtmlSlide sanitizado no servidor)
  const [instrucao, setInstrucao] = useState('');
  const [editando, setEditando] = useState(false);
  // Por slide: a instrução dada num slide não é passado de outro ("aumenta o título" do 1 não é
  // referência para "diminui um pouco" no 2).
  const [editLogs, setEditLogs] = useState<Record<number, string[]>>({});
  const [erroEdicao, setErroEdicao] = useState<string | null>(null);
  // Cada edição por IA gasta tokens: sobe este contador para o chip de custo reler o rastro.
  const [custoKey, setCustoKey] = useState(0);

  // Seletor "inspecionar": clica no elemento do preview e a instrução de IA
  // passa a mirar EXATAMENTE nele (identifier + caminho + trecho de HTML).
  interface ElementoAlvo { identifier?: string; path?: string; text?: string; outerHTML?: string }
  const [inspecionando, setInspecionando] = useState(false);
  const [alvo, setAlvo] = useState<ElementoAlvo | null>(null);
  // Texto editado direto no palco: o iframe avisa, e quem trata é a função mais recente (ver abaixo).
  const textoEditadoRef = useRef<((data: SlideTextEditedData) => void) | null>(null);

  // Desfazer/refazer desta sessão, e o rascunho do roteiro de movimento (null = igual ao gravado).
  const [historico, setHistorico] = useState<EditHistory>(EMPTY_HISTORY);
  const [ocupado, setOcupado] = useState(false);
  const [palcoKey, setPalcoKey] = useState(0);
  const [liveDraft, setLiveDraft] = useState<LiveDeck | null>(null);
  const [savingLive, setSavingLive] = useState(false);
  const [liveIssues, setLiveIssues] = useState<Array<{ slide: number; selector: string }>>([]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      // Só aceita a seleção vinda de um iframe de slide desta página (não de outra janela/aba).
      const fromSlideFrame = Array.from(document.querySelectorAll('iframe')).some(
        (frame) => frame.contentWindow !== null && frame.contentWindow === e.source,
      );
      if (!fromSlideFrame) return;
      const msg = e.data as { type?: string; data?: ElementoAlvo } | null;
      if (msg?.type === TEXT_EDITED_MESSAGE && msg.data) {
        textoEditadoRef.current?.(msg.data as unknown as SlideTextEditedData);
        return;
      }
      if (msg?.type !== 'ELEMENT_SELECTED' || !msg.data) return;
      setAlvo(msg.data);
      setInspecionando(false); // pick único, como no DevTools
      setPainel('ia');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const selectSlide = useCallback((next: number | ((cur: number) => number)) => {
    setActiveSlide(next);
    setAlvo(null);
    setInspecionando(false);
  }, []);

  // Versões
  const [versoes, setVersoes] = useState<PostVersion[]>([]);
  const [restaurando, setRestaurando] = useState<string | null>(null);

  // Downloads
  const [exportando, setExportando] = useState<{ formato: string; done: number; total: number } | null>(null);
  const [duplicando, setDuplicando] = useState(false);
  const [menuBaixar, setMenuBaixar] = useState(false);
  // Entrega: Canva e link público, sem sair do editor.
  const [menuEnviar, setMenuEnviar] = useState(false);
  const [hostAberto, setHostAberto] = useState(false);
  const [hostAutoplay, setHostAutoplay] = useState(false);
  const [hostShowCounter, setHostShowCounter] = useState(true);
  const [publicando, setPublicando] = useState(false);
  const [hostErro, setHostErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const p = await api.get<Post>(`/posts/${postId}`);
      setPost(p);
      // O deck foi trocado por inteiro (versão restaurada): o que havia para desfazer não vale mais.
      setHistorico(EMPTY_HISTORY);
      setLiveDraft(null);
      setEditLogs({});
      if (isHtmlContent(p.content)) {
        setContent(p.content);
        const fallback = p.content.format === 'reel' ? DEFAULT_INSTAGRAM_REEL_MOTION : DEFAULT_PRESENTATION_MOTION;
        setMotionDraft(normalizeMotionConfig(p.content.motion, fallback));
        setFormatoLegado(false);
      } else {
        setContent(null);
        setFormatoLegado(true);
      }
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui carregar o design.'));
    } finally {
      setCarregando(false);
    }
  }, [postId]);

  useEffect(() => {
    let cancelled = false;
    if (postId && marca) {
      localStorage.setItem(`editor_last_post_${marca}`, postId);
    }
    api
      .get<Post>(`/posts/${postId}`)
      .then((p) => {
        if (cancelled) return;
        setPost(p);
        setErro(null);
        if (isHtmlContent(p.content)) {
          setContent(p.content);
          const fallback = p.content.format === 'reel' ? DEFAULT_INSTAGRAM_REEL_MOTION : DEFAULT_PRESENTATION_MOTION;
          setMotionDraft(normalizeMotionConfig(p.content.motion, fallback));
          setFormatoLegado(false);
        } else {
          setContent(null);
          setFormatoLegado(true);
        }
      })
      .catch((e) => {
        if (cancelled) return;
        setErro(getApiErrorMessage(e, 'Não consegui carregar o design.'));
      })
      .finally(() => {
        if (!cancelled) setCarregando(false);
      });
    return () => {
      cancelled = true;
    };
  }, [postId, marca]);

  const carregarVersoes = useCallback(async () => {
    try {
      setVersoes(await api.get<PostVersion[]>(`/posts/${postId}/versions`));
    } catch { /* silencioso: painel mostra vazio */ }
  }, [postId]);

  useEffect(() => {
    if (painel !== 'versoes') return;
    let cancelled = false;
    api
      .get<PostVersion[]>(`/posts/${postId}/versions`)
      .then((list) => {
        if (!cancelled) setVersoes(list);
      })
      .catch(() => { /* silencioso: painel mostra vazio */ });
    return () => {
      cancelled = true;
    };
  }, [painel, postId]);

  const instrucaoRef = useRef<HTMLTextAreaElement>(null);

  const slideCount = content?.slides.length ?? 0;
  const irPara = useCallback((i: number) => {
    selectSlide(Math.min(Math.max(i, 0), Math.max(0, slideCount - 1)));
  }, [slideCount, selectSlide]);

  // Setas trocam de slide, menos quando a pessoa está digitando.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      selectSlide((cur) => Math.min(Math.max(cur + (e.key === 'ArrowRight' ? 1 : -1), 0), Math.max(0, slideCount - 1)));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [slideCount, selectSlide]);

  const usarSugestao = (texto: string) => {
    setInstrucao(texto);
    instrucaoRef.current?.focus();
  };
  const safeSlide = Math.min(activeSlide, Math.max(0, slideCount - 1));
  const canvasW = content?.width ?? 1080;
  const canvasH = content?.height ?? 1080;
  // Quantos espaços de foto o slide ativo tem (só para o selo da aba; o painel lê a lista de verdade).
  const espacosDeFoto = (content?.slides[safeSlide]?.html.match(/data-photo-slot=/g) ?? []).length;

  const contentRef = useRef<HtmlContent | null>(null);
  useEffect(() => {
    contentRef.current = content;
  }, [content]);

  // Troca o slide na tela, sem registrar (é o que o desfazer e o refazer usam).
  const trocarSlide = useCallback((idx: number, slide: SlideCode) => {
    setContent(prev => {
      if (!prev) return prev;
      const slides = prev.slides.slice();
      slides[idx] = slide;
      return { ...prev, slides };
    });
  }, []);

  // Toda alteração de slide que JÁ foi gravada (IA, texto, código, foto) passa por aqui e entra no histórico.
  const aplicarSlide = useCallback((idx: number, slide: SlideCode) => {
    const before = contentRef.current?.slides[idx];
    if (before) {
      setHistorico((h) => pushEntry(h, {
        kind: 'slide',
        label: `Alteração no slide ${idx + 1}`,
        index: idx,
        before: { html: before.html, css: before.css },
        after: { html: slide.html, css: slide.css },
      }));
    }
    trocarSlide(idx, slide);
  }, [trocarSlide]);

  // ── Estrutura do deck: duplicar, excluir, mover ───────────────────────────
  const rodarEstrutura = useCallback(async (op: StructureOp) => {
    const r = await api.post<{ content: unknown; slideCount: number }>(`/posts/${postId}/slides/structure`, op);
    if (isHtmlContent(r.content)) {
      setContent(r.content);
      const fallback = r.content.format === 'reel' ? DEFAULT_INSTAGRAM_REEL_MOTION : DEFAULT_PRESENTATION_MOTION;
      setMotionDraft(normalizeMotionConfig(r.content.motion, fallback));
    }
    // Os índices mudaram: rascunho de movimento e pedidos por slide deixam de corresponder.
    setLiveDraft(null);
    setEditLogs({});
    selectSlide(focusAfter(op, r.slideCount));
  }, [postId, selectSlide]);

  const mudarEstrutura = useCallback(async (op: StructureOp, label: string) => {
    const atual = contentRef.current;
    if (!atual || ocupado) return;
    let undo: StructureOp;
    if (op.op === 'delete') {
      const slide = atual.slides[op.index];
      if (!slide) return;
      const live = (atual.live as { slides?: unknown[] } | undefined)?.slides?.[op.index];
      const motion = (atual.motion as { perSlide?: Record<string, unknown> } | undefined)?.perSlide?.[String(op.index)];
      undo = inverseOf(op, { slide: { html: slide.html, css: slide.css }, live, motion });
    } else {
      undo = inverseOf(op);
    }
    setOcupado(true);
    setErro(null);
    try {
      await rodarEstrutura(op);
      setHistorico((h) => pushEntry(h, { kind: 'structure', label, undo, redo: op }));
      if (op.op === 'delete') showToast(`Slide ${op.index + 1} excluído. Desfazer traz de volta.`);
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui alterar os slides. A peça continua como estava.'));
    } finally {
      setOcupado(false);
    }
  }, [ocupado, rodarEstrutura]);

  // ── Desfazer e refazer ────────────────────────────────────────────────────
  const voltarOuAvancar = useCallback(async (direcao: 'undo' | 'redo') => {
    if (ocupado) return;
    const passo = direcao === 'undo' ? takeUndo(historico) : takeRedo(historico);
    if (!passo) return;
    const entry: HistoryEntry = passo.entry;
    setOcupado(true);
    setErro(null);
    try {
      if (entry.kind === 'slide') {
        const alvoSlide = direcao === 'undo' ? entry.before : entry.after;
        const r = await api.put<{ slideIndex: number; slide: SlideCode }>(
          `/posts/${postId}/slides/${entry.index}/code`,
          { html: alvoSlide.html, css: alvoSlide.css },
        );
        trocarSlide(r.slideIndex, r.slide);
        selectSlide(r.slideIndex);
      } else {
        await rodarEstrutura(direcao === 'undo' ? entry.undo : entry.redo);
      }
      setHistorico(passo.next);
    } catch (e) {
      setErro(getApiErrorMessage(e, direcao === 'undo' ? 'Não consegui desfazer.' : 'Não consegui refazer.'));
    } finally {
      setOcupado(false);
    }
  }, [ocupado, historico, postId, trocarSlide, selectSlide, rodarEstrutura]);

  // Ctrl+Z desfaz e Ctrl+Shift+Z (ou Ctrl+Y) refaz, menos quando a pessoa está digitando num campo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      void voltarOuAvancar(k === 'y' || e.shiftKey ? 'redo' : 'undo');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [voltarOuAvancar]);

  // ── Texto editado direto no palco ─────────────────────────────────────────
  const salvarTexto = useCallback(async (data: SlideTextEditedData) => {
    setErro(null);
    try {
      const r = await api.put<{ slideIndex: number; slide: SlideCode }>(`/posts/${postId}/slides/${safeSlide}/text`, data);
      aplicarSlide(r.slideIndex, r.slide);
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui salvar o texto. O slide continua como estava.'));
      // O palco ficou com o texto digitado, que não foi gravado: remonta para mostrar o que vale.
      setPalcoKey((k) => k + 1);
    }
  }, [postId, safeSlide, aplicarSlide]);
  useEffect(() => {
    textoEditadoRef.current = (data) => void salvarTexto(data);
  }, [salvarTexto]);

  const editarComIA = useCallback(async () => {
    const texto = instrucao.trim();
    if (!texto || editando || !content) return;
    setEditando(true);
    setErroEdicao(null);
    try {
      const resp = await api.post<{ slideIndex: number; slide: SlideCode }>(
        `/posts/${postId}/edit-slide`,
        {
          slideIndex: safeSlide,
          instruction: texto,
          // Sem isto cada edição chegava sem passado: "agora um pouco menor" não
          // tinha a que se referir e obrigava a reescrever a frase inteira.
          previousInstructions: editLogs[safeSlide] ?? [],
          ...(alvo ? { target: alvo } : {}),
        },
      );
      aplicarSlide(resp.slideIndex, resp.slide);
      // O step da edição é gravado em segundo plano (fail-open, sem await): reler na hora
      // podia pegar o rastro sem ele. Um respiro curto resolve sem virar polling.
      setTimeout(() => setCustoKey((k) => k + 1), 1200);
      const feita = alvo?.identifier ? `[${alvo.identifier}] ${texto}` : texto;
      setEditLogs(prev => ({ ...prev, [resp.slideIndex]: [...(prev[resp.slideIndex] ?? []).slice(-5), feita] }));
      setInstrucao('');
      setAlvo(null); // alvo consumido — o elemento pode nem existir mais após a edição
    } catch (e) {
      // Recusar a ativação da IA não é falha: o pedido fica no campo e nada aparece em vermelho.
      if (!isNativeAiDeclined(e)) setErroEdicao(getApiErrorMessage(e, 'A edição falhou — o slide continua como estava.'));
    } finally {
      setEditando(false);
    }
  }, [instrucao, editando, content, postId, safeSlide, aplicarSlide, alvo, editLogs]);

  const restaurar = useCallback(async (versionId: string) => {
    setRestaurando(versionId);
    try {
      await api.post(`/posts/${postId}/versions/${versionId}/restore`, {});
      await carregar();
      await carregarVersoes();
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui restaurar a versão.'));
    } finally {
      setRestaurando(null);
    }
  }, [postId, carregar, carregarVersoes]);

  const baixarDeck = useCallback(async (formato: DeckFileFormat) => {
    setMenuBaixar(false);
    setExportando({ formato, done: 0, total: slideCount });
    try {
      // Peça em rascunho: o servidor recusa, a pessoa lê o motivo e decide se entrega assim mesmo.
      await entregarOuConfirmarRascunho((confirmar) =>
        exportarDeck(postId, formato, (done, total) => setExportando({ formato, done, total }), {}, confirmar));
    } catch (e) {
      setErro(getApiErrorMessage(e, `Não consegui gerar o ${formato.toUpperCase()}.`));
    } finally {
      setExportando(null);
    }
  }, [postId, slideCount]);

  const normalizedContent = useMemo<HtmlDesignPostContent | null>(() => {
    if (!content) return null;
    return {
      ...(content as Record<string, unknown>),
      kind: 'html-design',
      version: 1,
      width: canvasW,
      height: canvasH,
      fonts: content.fonts ?? ['Inter'],
      slides: content.slides,
      motion: motionDraft,
    };
  }, [content, canvasW, canvasH, motionDraft]);

  // E-book / material A4: papel, não tela. Sem movimento, sem vídeo e sem moldura de Instagram.
  const isEbook = content?.format === 'ebook';
  const isInstagramCreative = Boolean(
    content && !isEbook && (
      content.format === 'single'
      || content.format === 'carousel'
      || content.format === 'story'
      || content.format === 'reel'
      || post?.type === 'CAROUSEL'
      || post?.type === 'SINGLE_IMAGE'
      || canvasW <= canvasH
    ),
  );

  const postName = post?.name ?? undefined;
  const baixarVideoWebm = useCallback(async () => {
    if (!normalizedContent) return;
    setMenuBaixar(false);
    setExportando({ formato: 'webm', done: 0, total: slideCount });
    try {
      await exportAnimatedDeckToWebm({
        postId,
        content: normalizedContent,
        motion: motionDraft,
        fileNameBase: postName,
        onProgress: (p) => setExportando({ formato: 'webm', done: p.done, total: p.total || slideCount }),
      });
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui exportar o vídeo animado.'));
    } finally {
      setExportando(null);
    }
  }, [normalizedContent, postId, motionDraft, postName, slideCount]);

  const enviarCanva = useCallback(async (mode: 'png' | 'pptx') => {
    setMenuEnviar(false);
    setErro(null);
    setExportando({ formato: 'canva', done: 0, total: slideCount });
    try {
      const r = await entregarOuConfirmarRascunho((confirmar) =>
        exportPostToCanva(postId, {
          ...(mode === 'pptx' ? { mode } : {}),
          confirmarRascunho: confirmar,
          onProgress: (done, total) => setExportando({ formato: 'canva', done, total: total || slideCount }),
        }));
      if (!r) return;
      if (r.designUrl) window.open(r.designUrl, '_blank', 'noopener');
      showToast(mode === 'pptx' ? 'Design editável criado no seu Canva.' : 'Slides enviados para o seu Canva.');
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui enviar para o Canva. Confira em Integrações se o Canva está conectado.'));
    } finally {
      setExportando(null);
    }
  }, [postId, slideCount]);

  const publicar = useCallback(async () => {
    setPublicando(true);
    setHostErro(null);
    try {
      const r = await entregarOuConfirmarRascunho((confirmar) =>
        publishPost(postId, { autoplay: hostAutoplay, showCounter: hostShowCounter }, confirmar));
      if (r) setPost((p) => (p ? { ...p, publicSlug: r.publicSlug, publishedAt: r.publishedAt } : p));
    } catch (e) {
      setHostErro(getApiErrorMessage(e, 'Não consegui publicar a apresentação.'));
    } finally {
      setPublicando(false);
    }
  }, [postId, hostAutoplay, hostShowCounter]);

  const despublicar = useCallback(async () => {
    setPublicando(true);
    setHostErro(null);
    try {
      await unpublishPost(postId);
      setPost((p) => (p ? { ...p, publicSlug: null, publishedAt: null } : p));
    } catch (e) {
      setHostErro(getApiErrorMessage(e, 'Não consegui tirar o link do ar.'));
    } finally {
      setPublicando(false);
    }
  }, [postId]);

  // O que impede a peça de ser final (texto não aprovado, foto pendente): gravado pelo servidor.
  const pendencias = useMemo(() => readFinalGate(content), [content]);

  const salvarAnimacao = useCallback(async (nextMotion: DeckMotionConfig) => {
    if (!content) return;
    setSavingMotion(true);
    setErro(null);
    try {
      const updatedContent: HtmlContent = { ...content, motion: nextMotion };
      await api.put(`/posts/${postId}`, { content: updatedContent });
      setContent(updatedContent);
      setMotionDraft(nextMotion);
      setMotionSaved(true);
      setTimeout(() => setMotionSaved(false), 2000);
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui salvar a configuração de animação.'));
    } finally {
      setSavingMotion(false);
    }
  }, [content, postId]);

  // Apresentação ao vivo: só existe quando a peça tem roteiro de movimento (`content.live`).
  const liveDeck = useMemo(
    () => normalizeLiveDeck((content as Record<string, unknown> | null)?.live, slideCount),
    [content, slideCount],
  );
  const [aoVivo, setAoVivo] = useState(false);
  // O que o palco toca: o rascunho do painel Animação quando existe, senão o roteiro gravado.
  const liveAtual = liveDraft ?? liveDeck;
  const liveDirty = liveDraft !== null && !sameLive(liveDraft, liveDeck);

  const salvarRoteiro = useCallback(async () => {
    if (!liveDraft) return;
    setSavingLive(true);
    setErro(null);
    try {
      const r = await api.put<{ live: LiveDeck | null; issues: Array<{ slide: number; selector: string }> }>(
        `/posts/${postId}/live`,
        { slides: liveDraft.slides },
      );
      setContent((prev) => {
        if (!prev) return prev;
        const resto: Record<string, unknown> = { ...prev };
        delete resto.live;
        return (r.live ? { ...resto, live: r.live } : resto) as HtmlContent;
      });
      setLiveDraft(null);
      setLiveIssues(r.issues ?? []);
      showToast(r.live ? 'Movimento salvo.' : 'O roteiro ficou sem movimento e foi retirado da peça.');
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui salvar o movimento.'));
    } finally {
      setSavingLive(false);
    }
  }, [liveDraft, postId]);

  // Aba "Animado": quando a peça tem roteiro, é ELE que toca ali, no lugar das entradas prontas.
  // O roteiro morava só no botão "Ao vivo", e a aba que a pessoa abre para ver o movimento
  // continuava mostrando a animação genérica.
  const liveStageRef = useRef<LiveDeckHandle>(null);
  const liveStageSlide = useRef(-1);
  const liveNoPalco = stageMode === 'animado' && !!liveAtual;
  useEffect(() => {
    if (!liveNoPalco) {
      liveStageSlide.current = -1;
      return;
    }
    // Miniatura ou paginador mudou o slide por fora: o player acompanha. Quando a mudança veio do
    // próprio player (clique ou seta dentro dele), os dois já estão iguais e nada é enviado.
    if (liveStageSlide.current === activeSlide) return;
    liveStageSlide.current = activeSlide;
    liveStageRef.current?.go(activeSlide + 1);
  }, [liveNoPalco, activeSlide]);
  const aoVivoRef = useRef<HTMLDivElement>(null);
  const fecharAoVivo = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    setAoVivo(false);
  }, []);
  const telaCheiaAoVivo = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else aoVivoRef.current?.requestFullscreen?.().catch(() => {});
  }, []);
  useEffect(() => {
    if (!aoVivo) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') fecharAoVivo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aoVivo, fecharAoVivo]);

  // Cria uma peça nova com o mesmo conteúdo e abre ela. A original fica como está.
  const duplicar = useCallback(async () => {
    setDuplicando(true);
    setErro(null);
    try {
      const copia = await api.post<{ id: string }>(`/posts/${postId}/duplicate`, {});
      router.push(`/${marca}/editor/${copia.id}`);
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui duplicar a peça.'));
      setDuplicando(false);
    }
  }, [postId, marca, router]);

  // ── Render ──────────────────────────────────────────────────────────────────

  if (carregando) {
    return (
      <div className={styles.center}>
        <span className={styles.loading}><Loader2 size={16} className="animate-spin" /> Carregando design…</span>
      </div>
    );
  }

  if (formatoLegado || !content) {
    return (
      <div className={styles.center}>
        <div className={styles.centerInner}>
          <h2>Formato não suportado pelo editor</h2>
          <p>
            {erro ?? 'Este design é de um formato legado. O acervo atual foi migrado para html-design — se este post importa, me avise no chat da Fábrica.'}
          </p>
          <Button onClick={() => router.push(`/${marca}/galeria`)}>Voltar à galeria</Button>
        </div>
      </div>
    );
  }

  const aba = (id: Painel, label: string, Icone: typeof Sparkles) => (
    <button
      key={id}
      type="button"
      role="tab"
      aria-selected={painel === id}
      onClick={() => setPainel(id)}
      className={[styles.tab, painel === id ? styles.tabActive : ''].join(' ')}
    >
      <Icone size={14} /> {label}
    </button>
  );

  const tituloPost = post?.name?.trim() || `${isEbook ? 'E-book' : TIPO_LABEL[post?.type ?? ''] ?? 'Design'} sem nome`;
  const semNome = !post?.name?.trim();

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <button type="button" onClick={() => router.push(`/${marca}/galeria`)} className={styles.back}>
          <ArrowLeft size={15} /> Galeria
        </button>
        <div className={styles.titleBlock}>
          <div className={[styles.title, semNome ? styles.titleMuted : ''].join(' ')} title={tituloPost}>{tituloPost}</div>
          <span className={styles.meta}>
            {isEbook
              ? `${slideCount} página${slideCount > 1 ? 's' : ''} · A4 vertical`
              : `${slideCount} slide${slideCount > 1 ? 's' : ''} · ${canvasW}×${canvasH}`}
          </span>
        </div>

        <div className={styles.actions}>
          <GenerationCostChip postId={postId} refreshKey={custoKey} />
          {liveAtual && (
            <button
              type="button"
              onClick={() => setAoVivo(true)}
              className={styles.btn}
              title="Apresenta em tela cheia com o movimento desta peça. Clique ou → avança, ← volta, F tela cheia, Esc sai."
            >
              <Presentation size={14} /> Apresentar
            </button>
          )}
          <button
            type="button"
            onClick={() => void duplicar()}
            disabled={duplicando}
            className={styles.btn}
            title="Cria uma cópia desta peça e abre a cópia. A original não muda."
          >
            {duplicando ? <Loader2 size={14} className="animate-spin" /> : <Copy size={14} />} Duplicar peça
          </button>
          <div className={styles.menuWrap}>
            <button
              type="button"
              onClick={() => { setMenuBaixar(false); setMenuEnviar(v => !v); }}
              disabled={exportando !== null}
              aria-haspopup="menu"
              aria-expanded={menuEnviar}
              className={styles.btn}
            >
              <Send size={14} /> Enviar <ChevronDown size={13} />
            </button>
            {menuEnviar && (
              <div className={styles.menu} role="menu">
                <button type="button" role="menuitem" className={styles.menuItem} onClick={() => { setMenuEnviar(false); setHostErro(null); setHostAberto(true); }}>
                  {post?.publicSlug ? 'Link público (no ar)' : 'Link público'}
                  <small>Página navegável, sem login, para mandar a quem vai ver</small>
                </button>
                <div className={styles.menuRule} />
                <button type="button" role="menuitem" className={styles.menuItem} onClick={() => void enviarCanva('pptx')}>
                  Canva, editável
                  <small>Um design só, com o texto ainda editável</small>
                </button>
                <button type="button" role="menuitem" className={styles.menuItem} onClick={() => void enviarCanva('png')}>
                  Canva, como imagens
                  <small>Cada slide vira uma imagem fiel ao que está aqui</small>
                </button>
              </div>
            )}
          </div>
          <div className={styles.menuWrap}>
            <button
              type="button"
              onClick={() => { setMenuEnviar(false); setMenuBaixar(v => !v); }}
              disabled={exportando !== null}
              aria-haspopup="menu"
              aria-expanded={menuBaixar}
              className={styles.btnPrimary}
            >
              {exportando
                ? <><Loader2 size={14} className="animate-spin" /> {exportando.formato.toUpperCase()} {exportando.done}/{exportando.total}</>
                : <><Download size={14} /> Baixar <ChevronDown size={13} /></>}
            </button>
            {menuBaixar && (
              <div className={styles.menu} role="menu">
                {!isEbook && (
                  <>
                    <button type="button" role="menuitem" onClick={() => void baixarDeck('mp4')} className={styles.menuItem}>
                      Vídeo MP4
                      <small>Com o movimento da peça, pronto para Instagram e WhatsApp. Leva alguns minutos.</small>
                    </button>
                    <button type="button" role="menuitem" onClick={() => void baixarVideoWebm()} className={styles.menuItem}>
                      Vídeo rápido (WebM)
                      <small>Gravado aqui no navegador, com a animação do vídeo</small>
                    </button>
                  </>
                )}
                {((isEbook
                  ? [
                      ['pdf', 'PDF em A4', 'Uma página por folha (210 × 297 mm), pronto para imprimir'],
                      ['zip', 'ZIP com PNGs', 'Uma imagem por página'],
                    ]
                  : [
                      ['zip', isInstagramCreative ? 'Pack Instagram (PNGs em ordem)' : 'ZIP com PNGs', 'Imagens em alta'],
                      ['pptx', 'PPTX editável', 'Visual fiel + textos editáveis'],
                      ['pdf', 'PDF do deck', 'Uma página por slide'],
                    ]) as Array<[DeckFileFormat, string, string]>).map(([f, label, hint]) => (
                  <button key={f} type="button" role="menuitem" onClick={() => void baixarDeck(f)} className={styles.menuItem}>
                    {label}
                    <small>{hint}</small>
                  </button>
                ))}
                <div className={styles.menuRule} />
                <button type="button" role="menuitem" className={styles.menuItem} onClick={() => { setMenuBaixar(false); void baixarSlide(postId, safeSlide, 'png'); }}>
                  {isEbook ? 'PNG desta página' : 'PNG deste slide'}
                </button>
                <button type="button" role="menuitem" className={styles.menuItem} onClick={() => { setMenuBaixar(false); void baixarSlide(postId, safeSlide, 'html'); }}>
                  {isEbook ? 'HTML desta página' : 'HTML deste slide'}
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {erro && <div className={styles.alert} role="alert">{erro}</div>}
      {pendencias && (
        <div className={styles.notice} role="status">
          <strong>{pendencias.blocking.length > 0 ? 'Rascunho.' : 'Atenção.'}</strong>{' '}
          {[...pendencias.blocking, ...pendencias.notes].join(' ')}
          {pendencias.blocking.length > 0 && ' Baixar, enviar ou publicar pede a sua confirmação.'}
        </div>
      )}

      <div className={[styles.body, slideCount > 1 ? '' : styles.bodySolo].join(' ')}>
        <section className={styles.stage} aria-label="Palco de edição do slide">
          <div className={styles.stageBar}>
            <div className={styles.stageModes} role="group" aria-label="Modo de visualização do palco" style={isEbook ? { display: 'none' } : undefined}>
              <button
                type="button"
                className={[styles.stageModeBtn, stageMode === 'palco' ? styles.stageModeBtnOn : ''].join(' ')}
                onClick={() => setStageMode('palco')}
              >
                Palco
              </button>
              <button
                type="button"
                className={[styles.stageModeBtn, stageMode === 'animado' ? styles.stageModeBtnOn : ''].join(' ')}
                onClick={() => { setStageMode('animado'); setInspecionando(false); }}
              >
                <Play size={12} /> Animado
              </button>
              {isInstagramCreative && (
                <button
                  type="button"
                  className={[styles.stageModeBtn, stageMode === 'instagram' ? styles.stageModeBtnOn : ''].join(' ')}
                  onClick={() => { setStageMode('instagram'); setInspecionando(false); }}
                >
                  <Smartphone size={12} /> Instagram
                </button>
              )}
              <button
                type="button"
                className={[styles.stageModeBtn, stageMode === 'video' ? styles.stageModeBtnOn : ''].join(' ')}
                onClick={() => { setStageMode('video'); setInspecionando(false); }}
              >
                <Clapperboard size={12} /> Vídeo
              </button>
            </div>

            {stageMode === 'palco' && (
              <button
                type="button"
                onClick={() => setInspecionando(v => !v)}
                title="Clique em um elemento do slide para mirar a edição de IA nele"
                aria-pressed={inspecionando}
                className={[styles.btn, inspecionando ? styles.btnActive : ''].join(' ')}
              >
                <Crosshair size={14} /> {inspecionando ? 'Clique em um elemento do slide…' : 'Selecionar elemento'}
              </button>
            )}
            {stageMode === 'animado' && (
              <button
                type="button"
                onClick={() => setMotionReplayKey((k) => k + 1)}
                className={styles.btn}
              >
                <RotateCcw size={14} /> {liveAtual ? 'Repetir do início do slide' : 'Repetir entrada'}
              </button>
            )}
            {alvo && !inspecionando && stageMode === 'palco' && (
              <span className={styles.target}>alvo: <code className={styles.code}>{alvo.identifier}</code></span>
            )}
            {stageMode === 'palco' && !inspecionando && !alvo && (
              <span className={styles.fine}>Dois cliques num texto para editar.</span>
            )}
            {stageMode === 'palco' && (
              <div className={styles.slideTools} role="group" aria-label="Ferramentas do slide">
                <button type="button" className={styles.iconBtn} onClick={() => void voltarOuAvancar('undo')} disabled={ocupado || historico.past.length === 0} aria-label="Desfazer" title={historico.past.length ? `Desfazer: ${historico.past[historico.past.length - 1]!.label} (Ctrl+Z)` : 'Nada para desfazer'}>
                  <Undo2 size={16} />
                </button>
                <button type="button" className={styles.iconBtn} onClick={() => void voltarOuAvancar('redo')} disabled={ocupado || historico.future.length === 0} aria-label="Refazer" title={historico.future.length ? `Refazer: ${historico.future[historico.future.length - 1]!.label} (Ctrl+Shift+Z)` : 'Nada para refazer'}>
                  <Redo2 size={16} />
                </button>
                <span className={styles.toolRule} aria-hidden="true" />
                <button type="button" className={styles.iconBtn} onClick={() => void mudarEstrutura({ op: 'move', index: safeSlide, to: safeSlide - 1 }, `Mover o slide ${safeSlide + 1}`)} disabled={ocupado || safeSlide === 0} aria-label="Mover o slide para antes" title="Mover este slide para antes">
                  <ArrowLeftToLine size={16} />
                </button>
                <button type="button" className={styles.iconBtn} onClick={() => void mudarEstrutura({ op: 'move', index: safeSlide, to: safeSlide + 1 }, `Mover o slide ${safeSlide + 1}`)} disabled={ocupado || safeSlide >= slideCount - 1} aria-label="Mover o slide para depois" title="Mover este slide para depois">
                  <ArrowRightToLine size={16} />
                </button>
                <button type="button" className={styles.iconBtn} onClick={() => void mudarEstrutura({ op: 'duplicate', index: safeSlide }, `Duplicar o slide ${safeSlide + 1}`)} disabled={ocupado} aria-label="Duplicar este slide" title="Duplicar este slide (a cópia entra logo depois)">
                  <CopyPlus size={16} />
                </button>
                <button type="button" className={styles.iconBtn} onClick={() => void mudarEstrutura({ op: 'delete', index: safeSlide }, `Excluir o slide ${safeSlide + 1}`)} disabled={ocupado || slideCount <= 1} aria-label="Excluir este slide" title={slideCount <= 1 ? 'A peça precisa de pelo menos um slide' : 'Excluir este slide (dá para desfazer)'}>
                  {ocupado ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />}
                </button>
              </div>
            )}
            {slideCount > 1 && stageMode !== 'video' && (
              <div className={styles.pager} role="group" aria-label="Navegar entre slides">
                <button type="button" className={styles.iconBtn} onClick={() => irPara(safeSlide - 1)} disabled={safeSlide === 0} aria-label="Slide anterior">
                  <ChevronLeft size={16} />
                </button>
                <span className={styles.pagerCount} aria-live="polite">{safeSlide + 1} / {slideCount}</span>
                <button type="button" className={styles.iconBtn} onClick={() => irPara(safeSlide + 1)} disabled={safeSlide >= slideCount - 1} aria-label="Próximo slide">
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>

          <div className={styles.canvasArea}>
            {stageMode === 'instagram' && normalizedContent ? (
              <InstagramPreviewFrame
                content={normalizedContent}
                brandName={marca}
                activeSlide={safeSlide}
                onSlideChange={selectSlide}
                motion={motionDraft}
              />
            ) : stageMode === 'video' && normalizedContent ? (
              <div
                className={styles.canvas}
                style={{ aspectRatio: `${canvasW} / ${canvasH}`, ['--ar' as string]: canvasW / canvasH, background: '#0b0b0c' }}
              >
                <RemotionDeckPlayer
                  content={normalizedContent}
                  motion={motionDraft}
                  brandName={marca}
                  autoPlay
                  loop
                />
              </div>
            ) : stageMode === 'animado' && normalizedContent ? (
              <div
                className={styles.canvas}
                style={{ aspectRatio: `${canvasW} / ${canvasH}`, ['--ar' as string]: canvasW / canvasH, background: '#0b0b0c' }}
              >
                {liveAtual ? (
                  <LiveDeckPlayer
                    key={`palco-${motionReplayKey}`}
                    ref={liveStageRef}
                    source={normalizedContent}
                    live={liveAtual}
                    start={safeSlide + 1}
                    title={tituloPost}
                    onState={(st) => {
                      liveStageSlide.current = st.slide - 1;
                      setActiveSlide(st.slide - 1);
                    }}
                  />
                ) : (
                <MotionStage
                  content={normalizedContent}
                  activeSlide={safeSlide}
                  motionConfig={motionDraft}
                  onNext={() => irPara(safeSlide + 1)}
                  onPrev={() => irPara(safeSlide - 1)}
                  replayKey={motionReplayKey}
                  showCounter
                  showProgressBar
                />
                )}
              </div>
            ) : (
              <div
                className={[styles.canvas, inspecionando ? styles.canvasInspecting : ''].join(' ')}
                style={{ aspectRatio: `${canvasW} / ${canvasH}`, ['--ar' as string]: canvasW / canvasH }}
              >
                <HtmlSlideRenderer key={palcoKey} content={content} activeSlide={safeSlide} onSlideChange={selectSlide} hideNav inspectorMode={inspecionando} textEditable />
              </div>
            )}
          </div>
        </section>

        {slideCount > 1 && (
          <nav className={styles.rail} aria-label="Slides do deck">
            {content.slides.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => selectSlide(i)}
                aria-label={`Slide ${i + 1}`}
                aria-current={i === safeSlide ? 'true' : undefined}
                className={[styles.thumb, i === safeSlide ? styles.thumbActive : ''].join(' ')}
              >
                <SlideThumb content={content} index={i} className={styles.thumbFrame} />
                <span className={styles.thumbNum}>{i + 1}</span>
              </button>
            ))}
          </nav>
        )}

        <div className={styles.panel}>
          <div className={styles.tabs} role="tablist">
            {aba('ia', 'Editar', Sparkles)}
            {aba('fotos', espacosDeFoto > 0 ? `Fotos (${espacosDeFoto})` : 'Fotos', ImagePlus)}
            {!isEbook && aba('animacao', 'Animação', Film)}
            {aba('codigo', 'Código', MessageSquareText)}
            {aba('versoes', 'Versões', History)}
          </div>

          <div className={styles.panelBody}>
            {painel === 'ia' && (
              <div className={styles.stack}>
                <div className={styles.heading}>{isEbook ? 'Página' : 'Slide'} {safeSlide + 1}: o que mudar?</div>
                <p className={styles.hint}>A IA altera só o que você pedir e guarda uma versão a cada edição.</p>

                {alvo && (
                  <div className={styles.targetBar}>
                    <Crosshair size={14} style={{ flexShrink: 0, color: 'var(--color-brand)' }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <code>{alvo.identifier}</code>
                      {alvo.text && <span style={{ color: 'var(--color-text-secondary)' }}> — “{alvo.text.slice(0, 48)}{(alvo.text.length ?? 0) > 48 ? '…' : ''}”</span>}
                    </div>
                    <button type="button" className={styles.iconBtn} onClick={() => setAlvo(null)} aria-label="Remover alvo" title="Remover alvo (a instrução volta a valer para o slide todo)">
                      <X size={14} />
                    </button>
                  </div>
                )}

                {erroEdicao && <div className={styles.alertInline} role="alert">{erroEdicao}</div>}

                <div className={styles.composer}>
                  <textarea
                    ref={instrucaoRef}
                    className={styles.textarea}
                    value={instrucao}
                    onChange={(e) => setInstrucao(e.target.value)}
                    onKeyDown={(e) => {
                      // Enter quebra linha. Numa caixa de 3 linhas, enviar no Enter
                      // disparava a edição no meio de uma frase.
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void editarComIA(); }
                    }}
                    placeholder={alvo ? 'O que fazer com este elemento?' : 'Descreva a mudança, ex.: "troca o fundo para o verde da marca"'}
                    aria-label="Instrução para a IA"
                    rows={3}
                    disabled={editando}
                  />
                  <div className={styles.composerBar}>
                    <span className={styles.fine}>
                      {typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl'}+Enter aplica
                    </span>
                    <button type="button" className={styles.apply} onClick={() => void editarComIA()} disabled={editando || !instrucao.trim()}>
                      {editando ? <><Loader2 size={14} className="animate-spin" /> Editando…</> : <><Sparkles size={14} /> {isEbook ? 'Aplicar na página' : 'Aplicar no slide'}</>}
                    </button>
                  </div>
                </div>

                <div className={styles.suggestions} role="group" aria-label="Sugestões de edição">
                  {SUGESTOES.map((sug) => (
                    <button key={sug.label} type="button" className={styles.chip} disabled={editando} onClick={() => usarSugestao(sug.texto)}>
                      {sug.label}
                    </button>
                  ))}
                </div>

                {!alvo && (
                  <p className={styles.fine}>
                    Para mirar um elemento, use <strong>Selecionar elemento</strong> acima do slide.
                  </p>
                )}

                {(editLogs[safeSlide]?.length ?? 0) > 0 && (
                  <div className={styles.logBlock}>
                    <div className={styles.logTitle}>Pedidos já aplicados neste slide</div>
                    {(editLogs[safeSlide] ?? []).map((m, i) => (
                      <div key={i} className={styles.log}><Check size={12} /> <span>{m}</span></div>
                    ))}
                    <div className={styles.fine}>A IA recebe esses pedidos como contexto: dá para dizer &quot;agora um pouco menos&quot;.</div>
                  </div>
                )}
              </div>
            )}

            {painel === 'fotos' && content.slides[safeSlide] && (
              <PhotoSlotsPanel
                key={`${postId}-${safeSlide}`}
                postId={postId}
                marca={marca}
                slideIndex={safeSlide}
                slideHtml={content.slides[safeSlide].html}
                onApplied={aplicarSlide}
                onPedirEspaco={() => {
                  setInstrucao('Adicione ao lado do texto uma área de foto vazia (data-photo-slot), sem alterar nenhum texto do slide.');
                  setPainel('ia');
                }}
              />
            )}

            {painel === 'animacao' && normalizedContent && (() => {
              // Com roteiro, o modo Animado toca o roteiro: a animação pronta abaixo só vale no vídeo exportado.
              const painelVideo = (
                <MotionPanel
                  postId={postId}
                  content={normalizedContent}
                  value={motionDraft}
                  onChange={(next) => {
                    setMotionDraft(next);
                    if (liveAtual) setStageMode('video');
                    else if (stageMode === 'palco') setStageMode('animado');
                  }}
                  onReplay={() => {
                    if (liveAtual) { setStageMode('video'); return; }
                    if (stageMode !== 'animado') setStageMode('animado');
                    setMotionReplayKey((k) => k + 1);
                  }}
                  onOpenVideoPlayer={() => setStageMode('video')}
                  onSave={salvarAnimacao}
                  saving={savingMotion}
                  savedFlag={motionSaved}
                  fileNameBase={post?.name ?? undefined}
                />
              );
              if (!liveAtual) return painelVideo;
              const tocar = () => {
                if (stageMode !== 'animado') setStageMode('animado');
                setMotionReplayKey((k) => k + 1);
              };
              return (
                <div className={styles.stack}>
                  <LiveMotionPanel
                    value={liveAtual}
                    slideIndex={safeSlide}
                    slideHtml={content.slides[safeSlide]?.html ?? ''}
                    onChange={(next) => { setLiveDraft(next); tocar(); }}
                    onReplay={tocar}
                    onSave={() => void salvarRoteiro()}
                    onDiscard={() => { setLiveDraft(null); tocar(); }}
                    dirty={liveDirty}
                    saving={savingLive}
                    issues={liveIssues}
                  />
                  <details className={styles.details}>
                    <summary>Animação do vídeo exportado</summary>
                    <p className={styles.fine}>Vale para o modo Vídeo e para o arquivo baixado. Não muda o que o modo Animado toca.</p>
                    {painelVideo}
                  </details>
                </div>
              );
            })()}

            {painel === 'codigo' && content.slides[safeSlide] && (
              <SlideCodeEditor
                postId={postId}
                slideIndex={safeSlide}
                slide={content.slides[safeSlide]}
                onSaved={aplicarSlide}
                maxAreaHeight={340}
              />
            )}

            {painel === 'versoes' && (
              <div className={styles.stack}>
                <div className={styles.heading}>Histórico de versões</div>
                {versoes.length === 0 && (
                  <p className={styles.hint}>Nenhuma versão ainda. Elas nascem a cada edição: de IA, de texto, de código ou de slides.</p>
                )}
                <div className={styles.versions}>
                  {versoes.map((v) => (
                    <div key={v.id} className={styles.version}>
                      <Clock size={14} style={{ flexShrink: 0, color: 'var(--color-text-tertiary)' }} />
                      <div className={styles.versionText}>
                        <div className={styles.versionName}>{v.label?.trim() || VERSION_SOURCE_LABEL[v.source]}</div>
                        <div className={styles.fine}>
                          {formatDate(v.createdAt)}{typeof v.slideCount === 'number' ? ` · ${v.slideCount} slides` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        className={styles.btn}
                        onClick={() => void restaurar(v.id)}
                        disabled={restaurando !== null}
                        title="Restaurar esta versão (o estado atual vira versão antes)"
                      >
                        {restaurando === v.id ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Restaurar
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className={styles.footnote}>
            <Presentation size={13} />
            <span>{isEbook
              ? 'Para imprimir ou enviar, baixe o PDF em A4: cada página vira uma folha de 210 × 297 mm, com o texto selecionável.'
              : 'Para edição visual completa, baixe o PPTX e abra no Canva ou PowerPoint. O texto continua editável.'}</span>
          </div>
        </div>
      </div>

      {hostAberto && (
        <PublicHostingModal
          publicSlug={post?.publicSlug ?? null}
          autoplay={hostAutoplay}
          showCounter={hostShowCounter}
          onAutoplayChange={setHostAutoplay}
          onShowCounterChange={setHostShowCounter}
          publishing={publicando}
          error={hostErro}
          onPublish={publicar}
          onUnpublish={despublicar}
          onClose={() => setHostAberto(false)}
        />
      )}

      {aoVivo && liveAtual && normalizedContent && (
        <div ref={aoVivoRef} className={styles.aoVivo} role="dialog" aria-label="Apresentação ao vivo">
          <LiveDeckPlayer
            source={normalizedContent}
            live={liveAtual}
            start={activeSlide + 1}
            title={tituloPost}
            onEscape={fecharAoVivo}
            onFullscreen={telaCheiaAoVivo}
            onState={(s) => setActiveSlide(s.slide - 1)}
          />
          <button type="button" onClick={fecharAoVivo} className={styles.aoVivoFechar} aria-label="Sair da apresentação ao vivo">
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
