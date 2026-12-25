'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowUp, Paperclip, Sparkles, X, MessageSquarePlus, Check, Loader2, StopCircle } from 'lucide-react';
import { AdviceList } from '@/components/studio/AdviceList';
import { decideEnterAction, isSessionBusy, matchSlashCommand } from '@/lib/studio/advice';
import { planFabricaOpening } from '@/lib/studio/createLinks';
import dynamic from 'next/dynamic';
const HtmlSlideRenderer = dynamic(() => import('@/components/design-document/HtmlSlideRenderer'), { ssr: false });
import { type HtmlDesignPostContent } from '@/lib/design/content';
const AsanaPopup = dynamic(() => import('@/components/studio/AsanaPopup').then(mod => ({ default: mod.AsanaPopup })), { ssr: false });
const CanvaPopup = dynamic(() => import('@/components/studio/CanvaPopup').then(mod => ({ default: mod.CanvaPopup })), { ssr: false });
const DrivePopup = dynamic(() => import('@/components/studio/DrivePopup').then(mod => ({ default: mod.DrivePopup })), { ssr: false });
import { NotificationCard } from '@/components/studio/NotificationCard';
const FolderPicker = dynamic(() => import('@/components/studio/FolderPicker'), { ssr: false });
const ArtifactPanel = dynamic(() => import('@/components/studio/ArtifactPanel').then(mod => ({ default: mod.ArtifactPanel })), { ssr: false });
import { RealtimePreview } from '@/components/studio/RealtimePreview';
const AiSpendBadge = dynamic(() => import('@/components/ai-usage/AiSpendBadge'), { ssr: false });
import { ChatMessageRow } from '@/components/studio/ChatMessageRow';
import { RecentArts } from '@/components/studio/RecentArts';
import SlideThumb from '@/components/design-document/SlideThumb';
import BriefingPanel from '@/components/studio/BriefingPanel';
import CreativeFormatBar, {
  CREATIVE_FORMAT_OPTIONS,
  formatDirectiveForPreset,
  type CreativeFormatPresetId,
} from '@/components/studio/CreativeFormatBar';
import { briefingModeForPreset, composeBriefing, EMPTY_BRIEFING, isBriefingEmpty, type Briefing } from '@/lib/studio/briefing';
import { designFormatForPreset } from '@/lib/studio/pieceFormat';
import BrandBundlePanel from '@/components/studio/BrandBundlePanel';
import NativeAiConversationControl from '@/components/ai/NativeAiConversationControl';
import { useFabricaWs } from '@/hooks/useStudioWs';
import { fetchBrandCached } from '@/lib/brand/brandFetchCache';
import { useBrandPermissions } from '@/hooks/useBrandPermissions';
import { confirmAction } from '@/components/ui/AppFeedbackProvider';
import s from './fabrica.module.css';

// ── Types ─────────────────────────────────────────────────────────────────────

type Attachment = { name: string; mimeType: string; dataBase64: string };

// O arquivo é convertido a base64 no NAVEGADOR e vai inteiro pelo WebSocket —
// não há upload nem teto em lugar nenhum da pilha. Com um anexo só isso já era
// arriscado; liberando vários, sem limite, uma seleção de PDFs estoura o frame
// e o request do Gemini.
//
// O teto é medido em bytes de ARQUIVO, não do base64: é o número que o usuário
// vê no explorador e o único que ele consegue conferir. Base64 infla ~33%, então
// 9MB de arquivo dão ~12MB no fio, dentro do limite de inline data do modelo.
const MAX_ANEXOS = 5;
const MAX_BYTES_ARQUIVOS = 9 * 1024 * 1024;
const MB = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(0)}MB`;

function attachmentPreviewLabel(attachment: Attachment): string {
  if (attachment.mimeType.startsWith('image/')) return `${attachment.name} · imagem`;
  return attachment.name;
}

const BrandbookUploaderModal = dynamic(() => import('@/components/brandbook/BrandbookUploaderModal'), { ssr: false });

const SLASH_COMMANDS = [
  { id: 'brandbook', label: '/brandbook', desc: 'Importar/atualizar Brandbook completo' },
  { id: 'asana', label: '/asana', desc: 'Abrir painel do Asana' },
  { id: 'canva', label: '/canva', desc: 'Abrir painel do Canva' },
  { id: 'drive', label: '/drive', desc: 'Abrir painel do Google Drive' },
  { id: 'editor', label: '/editor', desc: 'Abrir o editor atual' },
] as const;

type SlashId = typeof SLASH_COMMANDS[number]['id'];

// ── Helpers ───────────────────────────────────────────────────────────────────

async function fileToBase64(file: File): Promise<Attachment> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { name: file.name, mimeType: file.type || 'application/octet-stream', dataBase64: btoa(bin) };
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function FabricaPage() {
  const { marca } = useParams() as { marca: string };
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionIdFromUrl = searchParams ? searchParams.get('sessionId') : null;

  // Que conversa abrir, decidido UMA vez na montagem (ler o sessionStorage a cada render
  // causava loop de reconexão). Quem chega por um atalho de criar (`?formato=` ou `?nova=`:
  // "Nova apresentação", "Post", "Novo material"...) pediu peça NOVA e não reabre a conversa
  // guardada na aba. Antes reabria: a pessoa pedia uma peça nova e caía numa conversa antiga.
  const [abertura] = useState(() =>
    planFabricaOpening({
      sessionIdFromUrl,
      formatoFromUrl: searchParams?.get('formato') ?? null,
      novaFromUrl: searchParams?.get('nova') ?? null,
      storedSessionId: typeof window !== 'undefined' ? sessionStorage.getItem(`fabrica_session_${marca}`) : null,
    }),
  );
  // A conversa guardada na montagem é só a reserva para quando não há `?sessionId=`. Ela deixa
  // de valer quando a pessoa pede uma conversa nova (ver handleNewConversation).
  const [cachedSessionId, setCachedSessionId] = useState<string | null>(abertura.resume);

  const initialSessionId = sessionIdFromUrl || cachedSessionId;

  // Atalho de criar já usado: a conversa antiga deixa de ser a da aba e o parâmetro sai da URL.
  // Assim um F5 reabre a conversa nova (que a esta altura já está guardada), em vez de abrir
  // outra, e a resposta seguinte não sai com o prefixo de formato. O formato escolhido já
  // está no estado da barra de formatos.
  const atalhoConsumido = useRef(false);
  useEffect(() => {
    if (!abertura.startFresh || atalhoConsumido.current) return;
    atalhoConsumido.current = true;
    sessionStorage.removeItem(`fabrica_session_${marca}`);
    router.replace(`/${marca}/fabrica`);
  }, [abertura.startFresh, marca, router]);

  const {
    messages,
    currentDesign,
    workerStatus,
    progress,
    progressLabel,
    reviewMode,
    activeQuestion,
    notification,
    isStreaming,
    postId,
    connected,
    sessionId, // Extraído para salvar no storage
    sendMessage,
    answerQuestion,
    approve,
    decline,
    setReviewMode,
    resetSession,
    cancelGeneration,
    clearNotification,
    applySlideLocal,
    advice,
    returnedAdvice,
    clearReturnedAdvice,
    sendAdvice,
    updateAdvice,
    removeAdvice,
    interruptAndSend,
    interrupting,
  } = useFabricaWs(marca, initialSessionId);

  // "Ocupado" = cérebro fazendo stream OU pipeline rodando. É o portão único que
  // decide o que Enter faz, se o "Pausar e enviar" aparece e o texto do input.
  // Com pergunta na tela nunca está ocupado: o Enter responde a ela.
  const busy = isSessionBusy(isStreaming, workerStatus, activeQuestion !== null);

  const handleApproveImage = useCallback((url: string) => {
    const approveMsg = `Adorei a imagem ${url}. Por favor, aplique ela no meu design usando [EDIT].`;
    sendMessage(approveMsg);
  }, [sendMessage]);

  const handleRegenerateImage = useCallback((prompt: string) => {
    const regenMsg = `Pode gerar outra imagem para esse prompt? "${prompt}"`;
    sendMessage(regenMsg);
  }, [sendMessage]);

  // Persiste a sessão atual no sessionStorage para não perder ao trocar de aba
  useEffect(() => {
    if (sessionId) {
      sessionStorage.setItem(`fabrica_session_${marca}`, sessionId);
    }
  }, [sessionId, marca]);

  // Brand name (for header display)
  const [brandName, setBrandName] = useState('');
  useEffect(() => {
    let cancelled = false;
    fetchBrandCached<{ name?: string }>(marca, { requireAuth: 'optional' })
      .then((d) => { if (!cancelled && d?.name) setBrandName(d.name); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [marca]);

  // Input state
  const [input, setInput] = useState('');
  // A Visão geral abre esta tela já no formato pedido ("Nova imagem" → ?formato=ig-single-4x5).
  // Valor desconhecido cai em "Livre", como se o parâmetro não existisse.
  const [creativeFormat, setCreativeFormat] = useState<CreativeFormatPresetId>(() => {
    const pedido = searchParams?.get('formato');
    return CREATIVE_FORMAT_OPTIONS.find((o) => o.id === pedido)?.id ?? 'auto';
  });
  const [briefing, setBriefing] = useState<Briefing>(EMPTY_BRIEFING);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachErro, setAttachErro] = useState<string | null>(null);
  // Espelho síncrono da lista: o handler precisa decidir sobre o valor ATUAL,
  // e o estado do React só chega no próximo render.
  const attachmentsRef = useRef<Attachment[]>([]);
  const aplicarAnexos = useCallback((lista: Attachment[]) => {
    attachmentsRef.current = lista;
    setAttachments(lista);
  }, []);
  const [questionFreeform, setQuestionFreeform] = useState('');
  // Contexto externo anexado à PRÓXIMA mensagem (Asana/Canva/Drive e o aviso de
  // brandbook atualizado). Diferente das orientações em tempo real (advice.ts):
  // isto nunca chega à IA enquanto ela trabalha, só quando o usuário manda a
  // mensagem seguinte — por isso não serve para "aconselhar durante a geração"
  // (era esse o defeito do extinto /btw).
  const [asanaContext, setAsanaContext] = useState<string[]>([]);
  const [asanaAttachments, setAsanaAttachments] = useState<Attachment[]>([]);

  // UI state
  const [showSlash, setShowSlash] = useState(false);
  const [slashSearch, setSlashSearch] = useState('');
  const [slashIdx, setSlashIdx] = useState(0);
  const [showAsana, setShowAsana] = useState(false);
  const [showCanva, setShowCanva] = useState(false);
  const [showDrive, setShowDrive] = useState(false);
  const [showBrandbook, setShowBrandbook] = useState(false);
  const [previewSlide, setPreviewSlide] = useState(0);

  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const questionInputRef = useRef<HTMLInputElement>(null);

  const isScrolledUp = useRef(false);

  const handleThreadScroll = useCallback(() => {
    if (!threadRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = threadRef.current;
    // Se o usuário rolou para cima (mais de 50px do final), ativamos a flag
    isScrolledUp.current = scrollHeight - scrollTop - clientHeight > 50;
  }, []);

  // Auto-scroll thread (Smart Scroll)
  useEffect(() => {
    const toBottom = () => {
      if (threadRef.current && !isScrolledUp.current) {
        threadRef.current.scrollTop = threadRef.current.scrollHeight;
      }
    };
    requestAnimationFrame(toBottom);
    // O cartão da pergunta termina de ganhar altura depois do primeiro frame (fontes, markdown):
    // uma segunda passada curta garante que ele não fique atrás do campo de mensagem.
    const t = activeQuestion ? window.setTimeout(toBottom, 250) : undefined;
    return () => { if (t !== undefined) window.clearTimeout(t); };
  }, [messages, isStreaming, workerStatus, activeQuestion]);

  // Uma pergunta nova é um pedido de resposta: leva a pessoa até ela, mesmo que tenha rolado
  // para cima (ex.: o cartão de confirmar a regra de foto real nascia fora da vista e a geração
  // parecia travada).
  const activeQuestionId = activeQuestion?.id ?? null;
  useEffect(() => {
    if (activeQuestionId) isScrolledUp.current = false;
  }, [activeQuestionId]);

  // Auto-resize textarea (useLayoutEffect to avoid layout shift)
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = '22px';
    const scrollHeight = el.scrollHeight;
    el.style.height = `${Math.min(scrollHeight, 160)}px`;
  }, [input]);

  // Orientação que ninguém consumiu (geração terminou/expirou no meio) volta para o
  // campo em vez de sumir — "nada se perde" é literal aqui, o texto reaparece pronto
  // para ser reenviado como mensagem normal.
  const [prevReturnedAdvice, setPrevReturnedAdvice] = useState(returnedAdvice);
  if (prevReturnedAdvice !== returnedAdvice) {
    setPrevReturnedAdvice(returnedAdvice);
    if (returnedAdvice.length > 0) {
      const bloco = returnedAdvice.map(a => a.text).join('\n');
      setInput(prev => (prev.trim() ? `${prev}\n${bloco}` : bloco));
    }
  }
  useEffect(() => {
    if (returnedAdvice.length === 0) return;
    const t = setTimeout(() => clearReturnedAdvice(), 0);
    return () => clearTimeout(t);
  }, [returnedAdvice, clearReturnedAdvice]);

  // ── Slash menu ──────────────────────────────────────────────────────────────

  const filteredSlash = useMemo(() =>
    SLASH_COMMANDS.filter(c =>
      !slashSearch || c.id.includes(slashSearch) || c.desc.toLowerCase().includes(slashSearch),
    ),
  [slashSearch]);

  const applySlash = useCallback((id: SlashId) => {
    if (id === 'editor') {
      if (postId) {
        router.push(`/${marca}/editor/${postId}`);
      }
      setShowSlash(false);
      setSlashSearch('');
      setInput('');
      return;
    }
    if (id === 'brandbook') {
      setShowBrandbook(true);
      setShowSlash(false);
      setSlashSearch('');
      setInput(v => v.replace(/(\/[a-zA-Z0-9-]*)$/, ''));
      return;
    }
    if (id === 'asana') {
      setShowAsana(true);
      setShowSlash(false);
      setSlashSearch('');
      // Clear the slash command from input
      setInput(v => v.replace(/(\/[a-zA-Z0-9-]*)$/, ''));
      return;
    }
    if (id === 'canva') {
      setShowCanva(true);
      setShowSlash(false);
      setSlashSearch('');
      // Clear the slash command from input
      setInput(v => v.replace(/(\/[a-zA-Z0-9-]*)$/, ''));
      return;
    }
    if (id === 'drive') {
      setShowDrive(true);
      setShowSlash(false);
      setSlashSearch('');
      // Clear the slash command from input
      setInput(v => v.replace(/(\/[a-zA-Z0-9-]*)$/, ''));
      return;
    }
    setShowSlash(false);
    setSlashSearch('');
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [postId, router, marca]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setInput(val);
    const match = val.match(/(\/[a-zA-Z0-9-]*)$/);
    if (match) {
      setShowSlash(true);
      setSlashSearch(match[1].slice(1).toLowerCase());
      setSlashIdx(0);
      return;
    }
    
    setShowSlash(false);
    setSlashSearch('');
  }, []);

  // ── Send ────────────────────────────────────────────────────────────────────

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if ((!text && isBriefingEmpty(briefing)) || busy) return; // ocupado não envia mensagem normal — vira orientação (handleSendAdvice)

    if (text === '/editor') {
      if (postId) {
        router.push(`/${marca}/editor/${postId}`);
      }
      setInput('');
      return;
    }

    let fullMessage = composeBriefing(text, briefing, briefingModeForPreset(creativeFormat));
    const directive = formatDirectiveForPreset(creativeFormat);
    if (directive && !fullMessage.includes('[FORMATO SOLICITADO:')) {
      fullMessage = fullMessage ? `${directive}\n\n${fullMessage}` : directive;
    }
    if (asanaContext.length > 0) {
      fullMessage += `\n\n[Contexto Externo]\n${asanaContext.join('\n\n')}`;
    }

    const outboundAttachments: Attachment[] = [];
    if (attachments.length > 0) outboundAttachments.push(...attachments);
    if (asanaAttachments.length > 0) outboundAttachments.push(...asanaAttachments);

    // Se a pessoa não ativar a IA, a mensagem não sai e o que ela escreveu fica no campo.
    const enviada = await sendMessage(
      fullMessage,
      outboundAttachments.length > 0 ? outboundAttachments : undefined,
      designFormatForPreset(creativeFormat),
    );
    if (!enviada) return;
    setInput('');
    setCreativeFormat('auto');
    setBriefing(EMPTY_BRIEFING);
    aplicarAnexos([]);
    setAttachErro(null);
    setAsanaAttachments([]);
    setAsanaContext([]);
  }, [input, creativeFormat, briefing, busy, asanaContext, asanaAttachments, attachments, aplicarAnexos, sendMessage, postId, router, marca]);

  // Ocupado + Enter: vira uma orientação (lista "Orientações" acima do campo), não
  // uma mensagem — é o gesto "Aconselhar" da especificação.
  const handleSendAdvice = useCallback(() => {
    const text = input.trim();
    if (!text) return;
    // Um comando exato (ex.: usuário digitou "/editor", apertou Escape — o
    // dropdown fecha mas o texto fica — e então Enter, ou clicou direto no
    // botão de enviar ocupado) não deve virar orientação: isso navegaria com
    // sucesso antes desta feature, e virar "advice" faria o texto "/editor"
    // ser injetado como se fosse uma instrução de design real no próximo lote
    // (ver pipelineAdviceBlock/brainAdviceBlock no backend).
    const command = matchSlashCommand(text, SLASH_COMMANDS);
    if (command) {
      applySlash(command.id);
      return;
    }
    sendAdvice(text);
    setInput('');
  }, [input, sendAdvice, applySlash]);

  // "Pausar e enviar": interrompe agora (stream do cérebro ou lote do pipeline) e
  // manda a mensagem como um turno normal, com o contexto de onde parou.
  const handleInterrupt = useCallback(() => {
    const text = input.trim();
    if (!text || interrupting) return;
    const outboundAttachments: Attachment[] = [];
    if (attachments.length > 0) outboundAttachments.push(...attachments);
    if (asanaAttachments.length > 0) outboundAttachments.push(...asanaAttachments);
    interruptAndSend(text, outboundAttachments.length > 0 ? outboundAttachments : undefined, designFormatForPreset(creativeFormat));
    setInput('');
    aplicarAnexos([]);
    setAttachErro(null);
    setAsanaAttachments([]);
    setAsanaContext([]);
  }, [input, interrupting, attachments, asanaAttachments, interruptAndSend, aplicarAnexos, creativeFormat]);

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showSlash && filteredSlash.length > 0) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSlashIdx(i => (i + 1) % filteredSlash.length); return; }
      if (e.key === 'ArrowUp')   { e.preventDefault(); setSlashIdx(i => (i - 1 + filteredSlash.length) % filteredSlash.length); return; }
      if (e.key === 'Escape')    { e.preventDefault(); setShowSlash(false); return; }
    }
    if (e.key !== 'Enter') return;

    const action = decideEnterAction({
      shiftKey: e.shiftKey,
      ctrlKey: e.ctrlKey || e.metaKey,
      slashOpen: showSlash && filteredSlash.length > 0,
      busy,
      hasText: input.trim().length > 0,
    });

    switch (action) {
      case 'slash': e.preventDefault(); applySlash(filteredSlash[slashIdx].id); break;
      case 'advice': e.preventDefault(); handleSendAdvice(); break;
      case 'interrupt': e.preventDefault(); handleInterrupt(); break;
      case 'message': e.preventDefault(); handleSend(); break;
      case 'newline': case 'noop': default: break; // deixa o navegador cuidar (nova linha) ou não faz nada
    }
  };

  // Bytes reais do arquivo a partir do base64 (infla 4/3, menos o padding).
  // Evita carregar um campo a mais no tipo e no que trafega pelo WebSocket.
  const bytesDe = (a: Attachment) => Math.floor((a.dataBase64.length * 3) / 4);

  // `fileToBase64` de um PDF grande leva segundos, e nesse intervalo o usuário
  // consegue abrir o seletor de novo. Dois handlers liam o mesmo
  // `attachments.length` do closure, cada um concluía que cabiam mais dois, e a
  // caixa terminava acima do teto que existe justamente para não estourar o
  // frame. A reserva é feita em ref, ANTES do await, então o segundo handler já
  // enxerga o que o primeiro tomou.
  const reservaRef = useRef({ vagas: 0, bytes: 0 });

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const escolhidos = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (escolhidos.length === 0) return;
    setAttachErro(null);

    const emUso = attachmentsRef.current;
    const reserva = reservaRef.current;
    const motivos: string[] = [];

    const espaco = MAX_ANEXOS - emUso.length - reserva.vagas;
    if (espaco <= 0) { setAttachErro(`Máximo de ${MAX_ANEXOS} anexos por mensagem.`); return; }

    let orcamento = MAX_BYTES_ARQUIVOS - emUso.reduce((t, a) => t + bytesDe(a), 0) - reserva.bytes;
    const aprovados: File[] = [];
    for (const f of escolhidos) {
      if (aprovados.length >= espaco) { motivos.push(`só cabem ${MAX_ANEXOS} anexos por mensagem`); break; }
      if (f.size > orcamento) { motivos.push(`"${f.name}" não coube em ${MB(MAX_BYTES_ARQUIVOS)} somando os anexos`); continue; }
      orcamento -= f.size;
      aprovados.push(f);
    }

    // Todos os motivos, não só o último: violar contagem E tamanho ao mesmo
    // tempo dizia apenas "máximo de N anexos", e quem removia arquivos
    // continuava sendo recusado sem nunca saber que o problema era o tamanho.
    if (motivos.length > 0) setAttachErro([...new Set(motivos)].join('; ') + '.');
    if (aprovados.length === 0) return;

    reserva.vagas += aprovados.length;
    reserva.bytes += aprovados.reduce((t, f) => t + f.size, 0);
    try {
      const prontos = await Promise.all(aprovados.map(fileToBase64));
      aplicarAnexos([...attachmentsRef.current, ...prontos]);
    } finally {
      reserva.vagas -= aprovados.length;
      reserva.bytes -= aprovados.reduce((t, f) => t + f.size, 0);
    }
  };

  const handleNewConversation = useCallback(() => {
    void (async () => {
      if (busy) {
        const confirmed = await confirmAction(
          'Começar uma nova conversa? A geração atual continua no servidor, mas some daqui.',
          { title: 'Iniciar nova conversa', confirmLabel: 'Começar nova' },
        );
        if (!confirmed) return;
      }
      resetSession();
      // A conversa guardada na montagem não pode voltar como reserva quando o `?sessionId=`
      // sai da URL: sem isto, "Nova" numa conversa aberta pela galeria caía na conversa
      // antiga que a aba tinha antes.
      setCachedSessionId(null);
      router.replace(`/${marca}/fabrica`);
      setInput('');
      aplicarAnexos([]);
      setAttachErro(null);
      setAsanaContext([]);
      setPreviewSlide(0);
      setShowAsana(false);
    })();
  }, [busy, resetSession, aplicarAnexos, router, marca]);

  const { can, hint: permHint } = useBrandPermissions();
  // Gerar design consome cota do Gemini e cria post: exige papel de edição. Sem isto,
  // um VIEWER dispararia a geração e só descobriria o 403 depois da fila rodar.
  const canGenerate = can('generate');
  const canSend = (input.trim().length > 0 || !isBriefingEmpty(briefing)) && canGenerate;

  // ── Slash handler ───────────────────────────────────────────────────────────

  // ── Render ─────────────────────────────────────────────────────────────────

  const displayMessages = messages;

  // Fábrica vazia: sem conversa, sem arte e sem nada rodando. Nesse estado o preview à direita
  // só dizia "A arte aparece aqui" e a caixa de pedido ficava espremida no rodapé de uma coluna
  // estreita. Agora a caixa vai para o centro, larga, com as últimas artes da marca embaixo; o
  // preview volta assim que a primeira mensagem sai.
  const starting =
    displayMessages.length === 0 &&
    currentDesign.length === 0 &&
    workerStatus !== 'running' &&
    !isStreaming &&
    !activeQuestion;

  // ── Normaliza o formato do design pro preview (html-design, legacy) ─
  const designKind = (currentDesign[0] as { kind?: string } | undefined)?.kind;
  const isHtmlDesign = designKind === 'html-design';
  // totalSlides (do WS, ver useFabricaWs) é o total DE VERDADE assim que o primeiro
  // slide chega — slides.length sozinho só reflete o maior índice já recebido e
  // cresce aos saltos conforme os lotes chegam fora de ordem.
  const htmlDesignContent = currentDesign[0] as unknown as (HtmlDesignPostContent & { totalSlides?: number }) | undefined;
  const slideCount = isHtmlDesign
    ? Math.max(htmlDesignContent?.slides?.length ?? 0, htmlDesignContent?.totalSlides ?? 0)
    : currentDesign.length;

  // Índice clampeado (derivado): se um novo design tiver menos slides que o anterior,
  // mantém o preview dentro do range sem precisar de setState em effect.
  const safeSlide = Math.min(previewSlide, Math.max(0, slideCount - 1));
  // Slot ainda não chegou (geração progressiva em andamento) — mostra esqueleto
  // em vez de um iframe vazio/branco.
  const activeSlideMissing = isHtmlDesign && workerStatus === 'running' && !htmlDesignContent?.slides?.[safeSlide];

  // Status de (pré-)salvamento: o pipeline persiste os slides de forma incremental
  // no banco, então enquanto gera está "Salvando rascunho"; parado com arte = "Salvo".
  const saveStatus: 'saving' | 'saved' | null =
    currentDesign.length === 0 ? null
    : workerStatus === 'running' ? 'saving'
    : workerStatus === 'error' ? null
    : 'saved';

  return (
    <div className={`${s.root} ${starting ? s.rootStart : ''}`}>

      {/* Asana popup */}
      {showAsana && (
        <AsanaPopup
          onClose={() => setShowAsana(false)}
          onInject={(text, atts) => {
            setAsanaContext(prev => [...prev, text]);
            if (atts && atts.length > 0) {
              setAsanaAttachments(prev => [...prev, ...atts]);
            }
            setShowAsana(false);
          }}
        />
      )}

      {/* Canva popup */}
      {showCanva && (
        <CanvaPopup
          onClose={() => setShowCanva(false)}
          onInject={text => {
            setAsanaContext(prev => [...prev, text]);
            setShowCanva(false);
          }}
        />
      )}

      {/* Google Drive popup */}
      {showDrive && (
        <DrivePopup
          onClose={() => setShowDrive(false)}
          onInject={(text, atts) => {
            setAsanaContext(prev => [...prev, text]);
            if (atts && atts.length > 0) {
              setAsanaAttachments(prev => [...prev, ...atts]);
            }
            setShowDrive(false);
          }}
        />
      )}

      {/* ── Left panel: chat ───────────────────────────────────────────────── */}
      <aside className={s.chatPanel}>

        {/* Header */}
        <div className={s.chatHeader}>
          <div className={s.chatHeaderLeft}>
            <span className={s.chatTitle}>{brandName || marca}</span>
          </div>
          <div className={s.chatHeaderRight}>
            <AiSpendBadge slug={marca} compact />
            {!starting && <button
              className={s.newConvBtn}
              onClick={handleNewConversation}
              disabled={!canGenerate}
              title={canGenerate ? "Iniciar uma nova conversa" : permHint}
              aria-label="Iniciar nova conversa"
            >
              <MessageSquarePlus size={14} /> Nova
            </button>}
            <div className={s.connectionBadge} role="status" title={connected ? 'Conectado' : 'Reconectando...'}>
              <span className={`${s.connectionDot} ${connected ? s.connectionOnline : s.connectionOffline}`} />
              {!connected && <span className={s.connectionLabel}>Reconectando...</span>}
            </div>
          </div>
        </div>

        {/* Thread */}
        <div
          className={s.thread}
          ref={threadRef}
          onScroll={handleThreadScroll}
          role="log"
          aria-live="polite"
          aria-label="Conversa com a fábrica"
        >
          {displayMessages.length === 0 ? (
            <div className={s.emptyState}>
              <h1 className={s.emptyTitle}>
                O que vamos criar{brandName ? <> para <span className={s.emptyBrand}>{brandName}</span></> : ''}?
              </h1>
              <p className={s.emptySubtitle}>
                Descreva a peça. O agente pergunta o que faltar e gera com a ficha da marca.
              </p>
            </div>
          ) : (
            displayMessages.map(msg => {
              const isLastAiMsg = msg.role === 'assistant' && msg.id === messages[messages.length - 1]?.id;
              return (
                <ChatMessageRow
                  key={msg.id}
                  message={msg}
                  isStreamingMsg={isStreaming && isLastAiMsg}
                  onApproveImage={handleApproveImage}
                  onRegenerateImage={handleRegenerateImage}
                />
              );
            })
          )}

          {isStreaming && (messages.length === 0 || messages[messages.length - 1]?.role === 'user') && (
            <div className={s.aiRow}>
              <div className={s.aiAvatar}>
                <Sparkles size={11} />
              </div>
              <div className={`${s.aiBubble} ${s.aiBubbleLoading}`}>
                <div className={s.typingDots}>
                  <span />
                  <span />
                  <span />
                </div>
              </div>
            </div>
          )}

          {/* Active Question Accordion agora reside na thread e acompanha o fluxo de scroll */}
          {activeQuestion && (
            <div className={s.questionAccordion}>
              <div className={s.questionMeta}>
                <span className={s.questionPill}>Pergunta ativa</span>
                <span className={s.questionMode}>{activeQuestion.mode === 'auto' ? 'Modo automático' : 'Modo guiado'}</span>
              </div>
              <div className={s.questionHeader}>
                <Sparkles size={13} className={s.questionHeaderIcon} />
                <span>{activeQuestion.question}</span>
              </div>
              {activeQuestion.helperText && (
                <p className={s.questionHelper}>{activeQuestion.helperText}</p>
              )}
              {activeQuestion.previewImages && activeQuestion.previewImages.length > 0 && (
                <div className={s.questionPreviewGrid}>
                  {activeQuestion.previewImages.map((img, i) => (
                    <div key={`${img.url}-${i}`} className={s.questionPreviewCard}>
                      <img src={img.url} alt={img.label} className={s.questionPreviewImg} />
                      <span className={s.questionPreviewLabel}>{img.label}</span>
                    </div>
                  ))}
                </div>
              )}
              <div className={s.questionOptions}>
                {activeQuestion.options.map((opt) => (
                  <button
                    key={opt.id}
                    className={s.questionOptionBtn}
                    onClick={() => {
                      answerQuestion({ optionLabel: opt.value ?? opt.label });
                      setQuestionFreeform('');
                    }}
                    title={opt.description}
                  >
                    {opt.imageUrl && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={opt.imageUrl} alt={opt.label} className={s.questionOptionImg} />
                    )}
                    <span className={s.questionOptionLabel}>{opt.label}</span>
                    {opt.description && <span className={s.questionOptionDesc}>{opt.description}</span>}
                  </button>
                ))}
                {activeQuestion.allowFreeform && (
                  <div className={s.questionFreeformWrap}>
                    <input
                      ref={questionInputRef}
                      className={s.questionInput}
                      value={questionFreeform}
                      onChange={(e) => setQuestionFreeform(e.target.value)}
                      placeholder="Outro caminho? Digite aqui"
                    />
                    <button
                      className={`${s.questionOptionBtn} ${s.questionFreeformBtn}`}
                      onClick={() => {
                        if (!questionFreeform.trim()) {
                          questionInputRef.current?.focus();
                          return;
                        }
                        answerQuestion({ freeform: questionFreeform.trim() });
                        setQuestionFreeform('');
                      }}
                    >
                      Enviar outro
                    </button>
                  </div>
                )}
                {activeQuestion.allowSkip && (
                  <button
                    className={`${s.questionOptionBtn} ${s.questionSkipBtn}`}
                    onClick={() => {
                      answerQuestion({ skipped: true });
                      setQuestionFreeform('');
                    }}
                  >
                    Pular (Automático)
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Marca de atividade — o progresso NUMÉRICO mora no preview, e só lá.
              Barra, percentual, etapa e "parar" apareciam aqui e lá ao mesmo tempo:
              o mesmo label renderizado duas vezes na tela, competindo por atenção.
              Aqui fica apenas o sinal de que a Fábrica está viva, sem repetir dado. */}
          {workerStatus === 'running' && (
            <div className={s.chatActivity} role="status">
              <Loader2 size={13} className={s.spin} />
              <span>Gerando…</span>
            </div>
          )}
        </div>

        {/* Input area */}
        <div className={s.inputArea}>

          {/* Orientações em tempo real — substituem o /btw. Só existe algo aqui
              enquanto há pelo menos uma pendente ou aplicada nesta sessão. */}
          <AdviceList items={advice} onEdit={updateAdvice} onRemove={removeAdvice} />

          {/* Contexto externo (Asana/Canva/Drive/brandbook) para a PRÓXIMA mensagem */}
          {asanaContext.length > 0 && (
            <div className={s.contextStrip}>
              {asanaContext.map((c, i) => {
                const firstLine = c.split('\n').find(l => l.startsWith('•'))?.slice(2) ?? `${i + 1} tarefa${i > 0 ? 's' : ''}`;
                return (
                  <span key={`asana-${i}`} className={s.asanaPill}>
                    <img src="/asana-logo.svg" width={10} height={10} alt="Asana" className={s.asanaPillLogo} />
                    {firstLine.length > 30 ? firstLine.slice(0, 28) + '…' : firstLine}
                    <button
                      type="button"
                      className={s.pillRemove}
                      onClick={() => setAsanaContext(prev => prev.filter((_, j) => j !== i))}
                    ><X size={9} /></button>
                  </span>
                );
              })}
            </div>
          )}

          {/* Attachment strip */}
          {attachments.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
              {attachments.map((att, idx) => (
                <div key={`${att.name}-${idx}`} className={s.attachStrip}>
                  <Paperclip size={11} />
                  <span>{attachmentPreviewLabel(att)}</span>
                  <button
                    className={s.attachRemove}
                    aria-label={`Remover ${att.name}`}
                    onClick={() => { aplicarAnexos(attachmentsRef.current.filter((_, i) => i !== idx)); setAttachErro(null); }}
                  ><X size={11} /></button>
                </div>
              ))}
            </div>
          )}

          {attachErro && (
            <div role="status" style={{ fontSize: 12, color: 'var(--color-danger, #b91c1c)', marginBottom: 8 }}>
              {attachErro}
            </div>
          )}

          {asanaAttachments.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '8px' }}>
              {asanaAttachments.map((att, idx) => (
                <div key={idx} className={s.attachStrip}>
                  <Paperclip size={11} style={{ color: 'var(--color-text)' }} />
                  <span>{att.name}</span>
                  <button className={s.attachRemove} onClick={() => setAsanaAttachments(prev => prev.filter((_, i) => i !== idx))}><X size={11} /></button>
                </div>
              ))}
            </div>
          )}

          <div className={s.inputWrap}>
            <div className={s.formatRow}>
              <CreativeFormatBar
                value={creativeFormat}
                onChange={setCreativeFormat}
                disabled={busy || !canGenerate}
              />
            </div>
            {/* Slash command menu */}
            {showSlash && filteredSlash.length > 0 && (
              <div className={s.slashMenu} role="listbox">
                {filteredSlash.map((cmd, i) => (
                  <div
                    key={cmd.id}
                    className={`${s.slashItem} ${i === slashIdx ? s.slashActive : ''}`}
                    role="option"
                    aria-selected={i === slashIdx}
                    onMouseDown={e => { e.preventDefault(); applySlash(cmd.id); }}
                    onMouseEnter={() => setSlashIdx(i)}
                  >
                    <span className={s.slashLabel}>{cmd.label}</span>
                    <span className={s.slashDesc}>{cmd.desc}</span>
                  </div>
                ))}
              </div>
            )}

            <div className={s.optionsRow}>
            {/* Referências que a IA vai usar na geração — visíveis ANTES de
                gerar, junto dos demais controles de pré-envio (destino, anexo). */}
              <BrandBundlePanel slug={marca} />

            {/* Destino do deck, escolhido ANTES de gerar — sem isto ele nascia solto
                na raiz e só era achado caçando na galeria. */}
              <FolderPicker marca={marca} sessionId={sessionId} disabled={busy || !canGenerate} />

              <BriefingPanel value={briefing} onChange={setBriefing} disabled={busy || !canGenerate} mode={briefingModeForPreset(creativeFormat)} />

              {/* Modo de aprovação da sessão. Era uma faixa inteira ("Aprovação: Auto | Manual")
                  acima do preview; aqui fica junto do pedido, e dá para escolher antes de começar.
                  Desligado (padrão) = o agente aprova sozinho e segue. */}
              <button
                type="button"
                className={`${s.approvalBtn} ${reviewMode === 'manual' ? s.approvalBtnOn : ''}`}
                aria-pressed={reviewMode === 'manual'}
                onClick={() => setReviewMode(reviewMode === 'manual' ? 'auto' : 'manual')}
                disabled={!connected}
                title={reviewMode === 'manual'
                  ? 'Cada peça espera a sua aprovação. Clique para o agente aprovar sozinho.'
                  : 'O agente aprova sozinho e segue. Clique para aprovar cada peça.'}
              >
                <span className={s.approvalBox} aria-hidden="true">{reviewMode === 'manual' && <Check size={11} />}</span>
                Aprovo cada peça
              </button>

              {/* A IA do Designer ativada nesta conversa (a janela pergunta uma vez por conversa): fica
                  à vista, com o modelo da arte e o desligar. Some quando a conversa não tem a IA ativa. */}
              <NativeAiConversationControl sessionId={sessionId} format={designFormatForPreset(creativeFormat)} />
            </div>

            <div className={`${s.inputBar} ${!canGenerate ? s.inputBarDisabled : ''}`}>
              <button
                className={s.iconBtn}
                onClick={() => fileRef.current?.click()}
                title={canGenerate ? `Anexar arquivos (até ${MAX_ANEXOS})` : permHint}
                aria-label="Anexar arquivos"
                disabled={!canGenerate}
              >
                <Paperclip size={15} />
              </button>
              <input
                ref={fileRef}
                type="file"
                multiple
                accept="image/*,.pdf"
                className={s.visuallyHidden}
                onChange={handleFile}
              />
              <textarea
                ref={inputRef}
                className={s.inputField}
                value={input}
                onChange={handleInputChange}
                onKeyDown={handleKey}
                aria-label={busy ? 'Orientação para a fábrica enquanto ela trabalha' : 'Mensagem para a fábrica'}
                aria-describedby="fabricaInputHint"
                placeholder={
                  !canGenerate
                    ? 'Você não tem permissão para interagir com a fábrica nesta marca.'
                    : busy
                    ? 'Gerando... Enter envia uma orientação · Ctrl+Enter pausa e envia agora'
                    : messages.length === 0
                    ? 'Descreva o que você quer criar...'
                    : 'Refine ou peça ajustes... use / para comandos'
                }
                rows={1}
                disabled={!canGenerate}
              />
              {busy && (
                <button
                  type="button"
                  className={s.pauseSendBtn}
                  onClick={handleInterrupt}
                  disabled={input.trim().length === 0 || interrupting}
                  title="Interromper agora e enviar esta mensagem (Ctrl+Enter)"
                  aria-label="Pausar geração e enviar mensagem agora"
                >
                  {interrupting ? <Loader2 size={13} className={s.spin} /> : <StopCircle size={13} />}
                  <span className={s.pauseSendLabel}>Pausar e enviar</span>
                </button>
              )}
              <button
                className={`${s.sendBtn} ${(busy ? input.trim().length > 0 : canSend) ? s.sendActive : ''}`}
                onClick={busy ? handleSendAdvice : handleSend}
                disabled={busy ? input.trim().length === 0 : !canSend}
                title={busy ? 'Enviar como orientação (Enter)' : (canGenerate ? undefined : permHint)}
                aria-label={busy ? 'Enviar orientação' : 'Enviar mensagem'}
              >
                {busy ? <Sparkles size={14} /> : <ArrowUp size={15} />}
              </button>
            </div>
          </div>

          <p className={s.inputHint} id="fabricaInputHint">
            {!canGenerate
              ? permHint
              : busy
              ? 'Enter envia uma orientação · Ctrl+Enter pausa e envia agora · Shift+Enter nova linha'
              : 'Enter envia · Shift+Enter nova linha · / para comandos'}
          </p>

          {/* Pontos de partida para a página em branco: preenchem a caixa, não enviam. */}
          {starting && canGenerate && (
            <div className={s.suggestChips}>
              {[
                'Apresentação comercial de 6 slides',
                'Carrossel de 5 slides para o Instagram',
                'Proposta de serviços em PDF',
              ].map((sug) => (
                <button
                  key={sug}
                  type="button"
                  className={s.suggestChip}
                  onClick={() => {
                    setInput(sug);
                    inputRef.current?.focus();
                  }}
                >
                  {sug}
                </button>
              ))}
            </div>
          )}
        </div>

        {starting && (
          <div className={s.startRecent}>
            <RecentArts marca={marca} brandName={brandName || marca} />
          </div>
        )}
      </aside>

      {/* ── Right panel: preview ───────────────────────────────────────────── */}
      <section aria-label="Pré-visualização do design" className={`${s.previewPanel} ${currentDesign.length === 0 && workerStatus !== 'running' ? s.previewPanelIdle : ''}`}>

        {/* Ancorado, não flutuante: como bloco no fluxo ele empurra o preview em
            vez de cobrir justamente a arte sobre a qual você precisa decidir. */}
        <NotificationCard
          notification={notification}
          marca={marca}
          postId={postId}
          onApprove={approve}
          onDecline={decline}
          onDismiss={clearNotification}
        />

        {currentDesign.length === 0 ? (
          <div className={s.previewEmpty}>
            <div className={s.previewEmptyGradient} />
            <div className={s.previewEmptyContent}>
              {workerStatus === 'running' ? (
                <div className={s.buildView} style={{ padding: 0 }}>
                  <RealtimePreview messages={messages} isGenerating={true} />
                  
                  <div className={s.previewProgressWrap} style={{ position: 'absolute', bottom: 16, left: 16, right: 16, zIndex: 10 }}>
                    <div className={s.previewProgressBar} style={{ width: `${Math.max(4, progress)}%` }} />
                  </div>
                  <p className={s.previewProgressLabel} style={{ position: 'absolute', bottom: 32, left: 16, zIndex: 10, color: '#333', background: 'rgba(255,255,255,0.8)', padding: '2px 8px', borderRadius: 4 }}>
                    {progressLabel || 'Preparando...'} · {progress}%
                  </p>
                  
                  <button
                    type="button"
                    className={s.previewCancelBtn}
                    onClick={cancelGeneration}
                    title="Parar geração"
                    style={{ position: 'absolute', top: 16, right: 16, zIndex: 10 }}
                  >
                    Parar Geração
                  </button>
                </div>
              ) : (
                <div className={s.previewGhost}>
                  <p className={s.previewEmptyTitle}>A arte aparece aqui</p>
                  <p className={s.previewEmptyHint}>Cada slide entra no preview assim que fica pronto, enquanto o resto ainda é gerado.</p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <ArtifactPanel
            design={currentDesign[0]}
            postId={postId}
            brandName={brandName || marca}
            slideIndex={safeSlide}
            slideCount={slideCount}
            gerando={workerStatus === 'running'}
            onSlideChange={setPreviewSlide}
            onSlideCodeSaved={applySlideLocal}
          >
          <div className={s.previewContent}>
            {/* Progress overlay during update */}
            {workerStatus === 'running' && (
              <div className={s.previewTopBar}>
                <div className={s.previewTopProgress} style={{ width: `${progress}%` }} />
              </div>
            )}

            {/* Só "Salvando rascunho…" enquanto gera. O "Salvo" fixo ocupava uma linha para dizer
                o que é verdade o tempo todo: o pipeline persiste cada slide ao sair. */}
            {saveStatus === 'saving' && (
              <div className={`${s.saveBadge} ${s.saveBadgeSaving}`}>
                <Loader2 size={12} className={s.saveBadgeSpin} />
                Salvando rascunho…
              </div>
            )}

            {/* Slide renderer */}
            <div className={s.slideWrap}>
              {activeSlideMissing ? (
                <div className={s.slideSkeleton} key={`skeleton-${safeSlide}`}>
                  <div className={s.slideSkeletonShimmer} />
                  <span className={s.slideSkeletonLabel}>Gerando slide {safeSlide + 1}…</span>
                </div>
              ) : isHtmlDesign ? (
                <div className={s.slideFrame} key={`slide-${safeSlide}`}>
                  <HtmlSlideRenderer
                    // key no quadro força remount por slide: dispara a transição de entrada
                    // (fade/scale) do CSS a cada slide novo em vez de um "pop" instantâneo.
                    content={currentDesign[0] as unknown as HtmlDesignPostContent}
                    activeSlide={safeSlide}
                    hideNav
                  />
                </div>
              ) : null}
            </div>

            {/* Navegação numa linha só: setas nas pontas e as miniaturas no meio. Antes eram
                duas faixas (‹ 1/3 › e, abaixo, as miniaturas); a contagem já está na barra. */}
            {slideCount > 1 && (
              <div className={s.slideNav}>
                <button
                  type="button"
                  className={s.slideNavBtn}
                  onClick={() => setPreviewSlide(Math.max(0, safeSlide - 1))}
                  disabled={safeSlide === 0}
                  aria-label="Slide anterior"
                >‹</button>
                {/* Faixa de miniaturas: o slide de verdade; o que ainda não chegou é um espaço reservado */}
                <div className={s.thumbStrip}>
                  {Array.from({ length: slideCount }).map((_, i) => {
                    const pronto = isHtmlDesign && htmlDesignContent?.slides?.[i];
                    return (
                      <button
                        key={i}
                        type="button"
                        className={`${s.thumb} ${i === safeSlide ? s.thumbActive : ''}`}
                        onClick={() => setPreviewSlide(i)}
                        aria-label={`Slide ${i + 1}`}
                        aria-current={i === safeSlide ? 'true' : undefined}
                      >
                        {pronto && htmlDesignContent
                          ? <SlideThumb content={htmlDesignContent} index={i} className={s.thumbFrame} />
                          : <span className={s.thumbPending} />}
                        <span className={s.thumbNum}>{i + 1}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  className={s.slideNavBtn}
                  onClick={() => setPreviewSlide(Math.min(slideCount - 1, safeSlide + 1))}
                  disabled={safeSlide >= slideCount - 1}
                  aria-label="Próximo slide"
                >›</button>
              </div>
            )}
          </div>
          </ArtifactPanel>
        )}
      </section>

      <BrandbookUploaderModal
        slug={marca}
        isOpen={showBrandbook}
        onClose={() => setShowBrandbook(false)}
        onSuccess={(data) => {
          setAsanaContext((prev) => [
            ...prev,
            `Brandbook atualizado via upload (${data.svgsIndexed.total} SVGs indexados, cores: ${data.colors.join(', ')})`,
          ]);
        }}
      />
    </div>
  );
}
