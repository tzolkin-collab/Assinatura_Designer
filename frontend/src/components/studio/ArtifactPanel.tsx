'use client';

import styles from './ArtifactPanel.module.css';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Check, ChevronDown, Clapperboard, Code2, Copy, Download, Eye, Loader2, ExternalLink, Globe, Smartphone } from 'lucide-react';
import dynamic from 'next/dynamic';
import { baixarIrJson, baixarSlide, exportarDeck, type DeckFileFormat } from '@/lib/design/deckFile';
import { api, getApiErrorMessage } from '@/lib/api/client';
import { exportPostToCanva } from '@/lib/api/canvaExport';
import { publishPost, unpublishPost, type HostingConfig } from '@/lib/design/presentationHosting';
import { PublicHostingModal } from '@/components/shared/PublicHostingPanel';
import SlideCodeEditor, { type SlideCode } from '@/components/design-document/SlideCodeEditor';
import { entregarOuConfirmarRascunho, readFinalGate } from '@/lib/design/finalGate';
import GenerationCostChip from '@/components/generation-cost/GenerationCostChip';
import { isHtmlDesignContent } from '@/lib/design/content';
import {
  DEFAULT_INSTAGRAM_REEL_MOTION,
  DEFAULT_PRESENTATION_MOTION,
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

interface ArtifactPanelProps {
  /** Envelope do design (ir-design/html-design). `undefined` = nada gerado ainda. */
  design?: unknown;
  /** Existe assim que o primeiro slide é persistido — antes do fim da geração. */
  postId?: string;
  brandName?: string;
  slideIndex: number;
  slideCount: number;
  gerando: boolean;
  onSlideChange?: (index: number) => void;
  /** Persistiu a edição de código de um slide (aba Fonte) — atualize o preview. */
  onSlideCodeSaved?: (slideIndex: number, slide: SlideCode) => void;
  /** O preview que já existia (renderer + navegação + thumbs). */
  children: ReactNode;
}

type Aba = 'preview' | 'instagram' | 'video' | 'fonte';

/** A fonte do slide em foco — é o que o usuário vê na aba Fonte. */
function fonteDoSlide(design: unknown, index: number): { raw: unknown; texto: string } {
  const env = design as { ir?: { slides?: unknown[] }; slides?: unknown[] } | undefined;
  const raw = env?.ir?.slides?.[index] ?? env?.slides?.[index] ?? null;

  // html-design: mostra o CÓDIGO de verdade (CSS + HTML), não JSON escapado —
  // é o "ver os arquivos sendo gerados" do slide em foco, ao vivo.
  const slide = raw as { html?: unknown; css?: unknown } | null;
  if (slide && typeof slide.html === 'string') {
    const css = typeof slide.css === 'string' && slide.css.trim() ? `/* ===== CSS ===== */\n${slide.css}\n\n` : '';
    return { raw, texto: `${css}<!-- ===== HTML ===== -->\n${slide.html}` };
  }

  // ir-design (legado) e demais formatos: JSON estruturado.
  return { raw, texto: raw ? JSON.stringify(raw, null, 2) : '' };
}

/**
 * O artefato da Fábrica: o design como PREVIEW, como FONTE e como ARQUIVO.
 *
 * Antes daqui, a arte gerada só existia como pixel na tela — quem precisava levar a
 * apresentação para uma reunião não tinha o que baixar. Os downloads ficam habilitados
 * assim que o primeiro slide existe (não no fim da geração): cada slide é persistido no
 * instante em que aparece, então o arquivo do que já saiu é sempre gerável.
 */
export function ArtifactPanel({
  design,
  postId,
  brandName,
  slideIndex,
  slideCount,
  gerando,
  onSlideChange,
  onSlideCodeSaved,
  children,
}: ArtifactPanelProps) {
  const [aba, setAba] = useState<Aba>('preview');
  const [menuAberto, setMenuAberto] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [job, setJob] = useState<{ formato: DeckFileFormat | 'webm'; done: number; total: number } | null>(null);

  const [canvaDesignId, setCanvaDesignId] = useState<string | null>(null);
  const [canvaDesignName, setCanvaDesignName] = useState<string | null>(null);
  const [canvaExportUrl, setCanvaExportUrl] = useState<string | null>(null);
  const [canvaSyncEnabled, setCanvaSyncEnabled] = useState(false);
  const [canvaLastSyncedAt, setCanvaLastSyncedAt] = useState<string | null>(null);
  const [fetchingSync, setFetchingSync] = useState(false);
  const [togglingSync, setTogglingSync] = useState(false);
  const [exportandoCanva, setExportandoCanva] = useState(false);
  const [exportProgress, setExportProgress] = useState({ done: 0, total: 0 });
  const router = useRouter();

  // ── Hospedagem pública (Fase 5, Fatia 1) ──────────────────────────────────
  const [hostModalOpen, setHostModalOpen] = useState(false);
  const [publicSlug, setPublicSlug] = useState<string | null>(null);
  const [hostAutoplay, setHostAutoplay] = useState(false);
  const [hostShowCounter, setHostShowCounter] = useState(true);
  const [hostMotion, setHostMotion] = useState<DeckMotionConfig>(DEFAULT_PRESENTATION_MOTION);
  const [publishing, setPublishing] = useState(false);
  const [hostErro, setHostErro] = useState<string | null>(null);

  interface PostCanvaSyncDetails {
    canvaDesignId?: string | null;
    canvaDesignName?: string | null;
    canvaExportUrl?: string | null;
    canvaSyncEnabled?: boolean;
    canvaLastSyncedAt?: string | null;
    publicSlug?: string | null;
    hostingConfig?: HostingConfig | null;
  }

  const handlePublish = async () => {
    if (!postId) return;
    setPublishing(true);
    setHostErro(null);
    try {
      const result = await entregarOuConfirmarRascunho((confirmar) =>
        publishPost(postId, { autoplay: hostAutoplay, showCounter: hostShowCounter, motion: hostMotion }, confirmar),
      );
      if (result) setPublicSlug(result.publicSlug);
    } catch (err) {
      setHostErro(getApiErrorMessage(err, 'Falha ao publicar a apresentação.'));
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublish = async () => {
    if (!postId) return;
    setPublishing(true);
    setHostErro(null);
    try {
      await unpublishPost(postId);
      setPublicSlug(null);
    } catch (err) {
      setHostErro(getApiErrorMessage(err, 'Falha ao despublicar.'));
    } finally {
      setPublishing(false);
    }
  };

  const designRef = useRef(design);
  useEffect(() => {
    designRef.current = design;
  }, [design]);

  useEffect(() => {
    if (!postId) return;
    let cancelled = false;
    api
      .get<PostCanvaSyncDetails>(`/posts/${postId}`)
      .then((data) => {
        if (cancelled) return;
        setCanvaDesignId(data.canvaDesignId || null);
        setCanvaDesignName(data.canvaDesignName || null);
        setCanvaExportUrl(data.canvaExportUrl || null);
        setCanvaSyncEnabled(Boolean(data.canvaSyncEnabled));
        setCanvaLastSyncedAt(data.canvaLastSyncedAt || null);
        setPublicSlug(data.publicSlug || null);
        const hc = data.hostingConfig ?? {};
        setHostAutoplay(Boolean(hc.autoplay));
        setHostShowCounter(hc.showCounter !== false);
        const curDesign = designRef.current;
        const contentFallback = isHtmlDesignContent(curDesign) && curDesign.format === 'reel'
          ? DEFAULT_INSTAGRAM_REEL_MOTION
          : DEFAULT_PRESENTATION_MOTION;
        const designMotion = isHtmlDesignContent(curDesign) ? curDesign.motion : undefined;
        setHostMotion(normalizeMotionConfig(hc.motion ?? designMotion, contentFallback));
      })
      .catch((err) => {
        console.warn('[ArtifactPanel] Erro ao carregar status do Canva:', err);
      });
    return () => {
      cancelled = true;
    };
  }, [postId]);

  const handleManualFetch = async () => {
    if (!postId) return;
    setFetchingSync(true);
    setErro(null);
    try {
      const data = await api.post<PostCanvaSyncDetails>(`/canva/sync/${postId}/fetch`, {});
      setCanvaDesignName(data.canvaDesignName || null);
      setCanvaExportUrl(data.canvaExportUrl || null);
      setCanvaLastSyncedAt(data.canvaLastSyncedAt || null);
    } catch (err) {
      setErro(getApiErrorMessage(err, 'Falha ao buscar atualização do Canva.'));
    } finally {
      setFetchingSync(false);
    }
  };

  const handleToggleSync = async (enabled: boolean) => {
    if (!postId) return;
    setTogglingSync(true);
    setErro(null);
    try {
      const data = await api.post<PostCanvaSyncDetails>(`/canva/sync/${postId}/toggle`, { enabled });
      setCanvaSyncEnabled(Boolean(data.canvaSyncEnabled));
    } catch (err) {
      setErro(getApiErrorMessage(err, 'Falha ao alterar sincronização automática.'));
    } finally {
      setTogglingSync(false);
    }
  };

  const handleExportCanva = async () => {
    if (!postId) return;
    setExportandoCanva(true);
    setErro(null);
    try {
      const result = await entregarOuConfirmarRascunho((confirmar) =>
        exportPostToCanva(postId, {
          confirmarRascunho: confirmar,
          onProgress: (done, total) => setExportProgress({ done, total: total || slideCount }),
        }),
      );
      if (!result) return;
      const data = await api.get<PostCanvaSyncDetails>(`/posts/${postId}`).catch(() => null);
      if (data) {
        setCanvaDesignId(data.canvaDesignId || null);
        setCanvaDesignName(data.canvaDesignName || null);
        setCanvaExportUrl(data.canvaExportUrl || null);
        setCanvaSyncEnabled(Boolean(data.canvaSyncEnabled));
        setCanvaLastSyncedAt(data.canvaLastSyncedAt || null);
        setPublicSlug(data.publicSlug || null);
        const hc = data.hostingConfig ?? {};
        setHostAutoplay(Boolean(hc.autoplay));
        setHostShowCounter(hc.showCounter !== false);
        const contentFallback = isHtmlDesignContent(design) && design.format === 'reel'
          ? DEFAULT_INSTAGRAM_REEL_MOTION
          : DEFAULT_PRESENTATION_MOTION;
        const designMotion = isHtmlDesignContent(design) ? design.motion : undefined;
        setHostMotion(normalizeMotionConfig(hc.motion ?? designMotion, contentFallback));
      }
    } catch (err) {
      setErro(getApiErrorMessage(err, 'Falha ao exportar para o Canva.'));
    } finally {
      setExportandoCanva(false);
    }
  };

  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuAberto) return;
    const fora = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setMenuAberto(false);
    };
    document.addEventListener('mousedown', fora);
    return () => document.removeEventListener('mousedown', fora);
  }, [menuAberto]);

  const finalGate = readFinalGate(design);
  const temArtefato = Boolean(design) && slideCount > 0;
  const podeBaixar = temArtefato && Boolean(postId);
  const fonte = temArtefato ? fonteDoSlide(design, slideIndex).texto : '';

  // Slide html-design com deck persistido e geração PARADA: código editável.
  // Durante a geração é só leitura — o sync final do pipeline reescreveria a
  // edição manual feita no meio.
  const rawSlide = temArtefato ? (fonteDoSlide(design, slideIndex).raw as { html?: unknown; css?: unknown } | null) : null;
  const slideEditavel: SlideCode | null =
    !gerando && rawSlide && typeof rawSlide.html === 'string'
      ? { html: rawSlide.html, css: typeof rawSlide.css === 'string' ? rawSlide.css : undefined }
      : null;

  const copiarFonte = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(fonte);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1800);
    } catch {
      setErro('Não consegui copiar (o navegador bloqueou a área de transferência).');
    }
  }, [fonte]);

  const comErro = useCallback(async (acao: () => Promise<void>) => {
    setErro(null);
    setMenuAberto(false);
    try {
      await acao();
    } catch (e) {
      setErro(getApiErrorMessage(e, 'Não consegui gerar o arquivo.'));
    }
  }, []);

  const baixarDeck = useCallback(
    (formato: DeckFileFormat) =>
      comErro(async () => {
        if (!postId) return;
        setJob({ formato, done: 0, total: slideCount });
        try {
          await entregarOuConfirmarRascunho((confirmar) =>
            exportarDeck(postId, formato, (done, total) => setJob({ formato, done, total: total || slideCount }), {}, confirmar),
          );
        } finally {
          setJob(null);
        }
      }),
    [comErro, postId, slideCount],
  );

  const itemMenu = (label: string, hint: string, onClick: () => void, disabled = false) => (
    <button type="button" role="menuitem" onClick={onClick} disabled={disabled} className={styles.menuItem}>
      {label}
      <small>{hint}</small>
    </button>
  );

  const htmlDesign = isHtmlDesignContent(design) ? design : null;
  // E-book A4 é retrato, mas é papel: não ganha a moldura de Instagram.
  const isInstagramCreative = Boolean(
    htmlDesign && (htmlDesign.format as string) !== 'ebook' && (
      htmlDesign.format === 'single'
      || htmlDesign.format === 'carousel'
      || htmlDesign.format === 'story'
      || htmlDesign.format === 'reel'
      || (htmlDesign.width > 0 && htmlDesign.height > 0 && htmlDesign.width <= htmlDesign.height)
    ),
  );

  const baixarVideoWebm = useCallback(
    () =>
      comErro(async () => {
        if (!postId || !htmlDesign) return;
        setJob({ formato: 'webm', done: 0, total: slideCount });
        try {
          await exportAnimatedDeckToWebm({
            postId,
            content: htmlDesign,
            motion: hostMotion,
            fileNameBase: brandName,
            onProgress: (p) => setJob({ formato: 'webm', done: p.done, total: p.total || slideCount }),
          });
        } finally {
          setJob(null);
        }
      }),
    [comErro, postId, htmlDesign, slideCount, hostMotion, brandName],
  );

  const botaoAba = (id: Aba, label: string, Icone: typeof Eye) => (
    <button
      type="button"
      role="tab"
      aria-selected={aba === id}
      onClick={() => setAba(id)}
      disabled={(id === 'fonte' || id === 'video' || id === 'instagram') && !temArtefato}
      className={[styles.tab, aba === id ? styles.tabActive : ''].join(' ')}
    >
      <Icone size={14} /> {label}
    </button>
  );

  return (
    // absolute+inset em vez de height:100% — dentro de um item flex (.previewPanel na
    // Fábrica) percentage-height não resolvia de forma confiável, encolhendo o corpo
    // do preview a uma fração da altura real e empurrando a navegação de slides.
    <div className={styles.root}>
      {/* ── Barra do artefato ────────────────────────────────────────────────── */}
      <div className={styles.toolbar}>
        <div className={styles.tabs} role="tablist">
          {botaoAba('preview', 'Preview', Eye)}
          {isInstagramCreative && botaoAba('instagram', 'Instagram', Smartphone)}
          {htmlDesign && botaoAba('video', 'Vídeo', Clapperboard)}
          {botaoAba('fonte', 'Fonte', Code2)}
        </div>

        <span className={`${styles.meta} ${styles.optional}`}>
          {temArtefato
            ? `${slideCount} slide${slideCount > 1 ? 's' : ''}${gerando ? ' · gerando…' : ''}`
            : gerando ? 'gerando…' : ''}
        </span>

        {/* Custo estimado do deck. Refaz a leitura a cada slide que entra e quando a geração
            termina (cada slide persistido já tem seus steps no rastro), então o valor acompanha
            a geração sem polling. Ancorado à esquerda: aqui o chip está longe da borda direita. */}
        <span className={styles.optional}>
          <GenerationCostChip postId={postId} refreshKey={`${gerando ? 'g' : 'i'}:${slideCount}`} align="start" />
        </span>

        <div className={styles.toolbarEnd}>
          <div ref={boxRef} className={styles.menuWrap}>
            <button
              type="button"
              onClick={() => setMenuAberto((v) => !v)}
              disabled={!podeBaixar || job !== null}
              title={podeBaixar ? 'Baixar o design' : 'Disponível assim que o primeiro slide sair'}
              aria-haspopup="menu"
              aria-expanded={menuAberto}
              className={styles.btn}
            >
              {job ? <Loader2 size={14} className={styles.spin} /> : <Download size={14} />}
              <span className={styles.btnLabel}>{job ? `${job.formato.toUpperCase()} ${job.done}/${job.total}` : 'Baixar'}</span>
              {!job && <ChevronDown size={13} />}
            </button>

            {menuAberto && (
              <div className={styles.menu} role="menu">
                {htmlDesign && itemMenu('Vídeo animado (WebM)', 'Renderiza slides animados em vídeo no navegador', () => void baixarVideoWebm())}
                {itemMenu(
                  isInstagramCreative ? 'Pack Instagram (PNGs em ordem)' : 'ZIP com os PNGs',
                  `${slideCount} ${slideCount > 1 ? 'imagens' : 'imagem'} em alta`,
                  () => void baixarDeck('zip'),
                )}
                {itemMenu('PPTX editável', 'Texto, formas e imagens editáveis (PowerPoint/Canva)', () => void baixarDeck('pptx'))}
                {itemMenu('PDF do deck', 'Uma página por slide, texto de verdade', () => void baixarDeck('pdf'))}
                <div className={styles.menuRule} />
                {itemMenu('PNG deste slide', `Slide ${slideIndex + 1}`, () =>
                  void comErro(() => baixarSlide(postId!, slideIndex, 'png')),
                )}
                {itemMenu('HTML deste slide', 'O documento que vira a arte', () =>
                  void comErro(() => baixarSlide(postId!, slideIndex, 'html')),
                )}
                {itemMenu('JSON do design', 'A fonte do deck inteiro', () =>
                  void comErro(async () => baixarIrJson(design, postId)),
                )}
                {/* Sem vínculo com o Canva, o envio mora aqui: antes era uma faixa inteira acima
                    do slide só para dizer "Não exportado". Com vínculo, a faixa volta (abaixo). */}
                {!canvaDesignId && (
                  <>
                    <div className={styles.menuRule} />
                    {itemMenu('Enviar para o Canva', 'Vira um design editável na sua conta do Canva', () => {
                      setMenuAberto(false);
                      void handleExportCanva();
                    }, exportandoCanva)}
                  </>
                )}
              </div>
            )}
          </div>

          {/* Hospedar apresentação — recurso qualitativamente diferente de um
              download: cria uma página pública persistente, não um arquivo de
              uma vez só. Por isso fica no próprio botão, fora do menu de Baixar. */}
          <button
            type="button"
            onClick={() => setHostModalOpen(true)}
            disabled={!podeBaixar}
            title={podeBaixar ? 'Hospedar como apresentação pública navegável' : 'Disponível assim que o primeiro slide sair'}
            className={[styles.btn, publicSlug ? styles.btnOn : ''].join(' ')}
          >
            <Globe size={14} />
            <span className={styles.btnLabel}>{publicSlug ? 'Hospedado' : 'Hospedar'}</span>
          </button>
        </div>
      </div>

      {/* Canva: uma linha só, e só quando há o que dizer (vínculo existente ou envio em curso). */}
      {postId && (canvaDesignId || exportandoCanva) && (
        <div className={styles.canva}>
          <span className={[styles.canvaDot, canvaDesignId ? styles.canvaDotOn : ''].join(' ')} />
          <span className={styles.canvaTitle}>
            {canvaDesignId ? `Canva: ${canvaDesignName || 'Conectado'}` : 'Não exportado para o Canva'}
          </span>

          {canvaDesignId ? (
            <>
              <span className={styles.canvaMeta}>
                {canvaLastSyncedAt ? `Última sincronização: ${new Date(canvaLastSyncedAt).toLocaleString('pt-BR')}` : 'Nunca sincronizado'}
              </span>
              <div className={styles.canvaActions}>
                <label className={styles.canvaCheck}>
                  <input
                    type="checkbox"
                    checked={canvaSyncEnabled}
                    disabled={togglingSync}
                    onChange={(e) => handleToggleSync(e.target.checked)}
                  />
                  <span>Sincronizar sozinho</span>
                </label>
                <button type="button" className={styles.linkBtn} onClick={handleManualFetch} disabled={fetchingSync}>
                  {fetchingSync ? 'Buscando...' : 'Puxar dados'}
                </button>
                <button type="button" className={styles.linkBtn} onClick={handleExportCanva} disabled={exportandoCanva}>
                  {exportandoCanva ? `Enviando (${exportProgress.done}/${exportProgress.total})...` : 'Atualizar arte'}
                </button>
                {canvaExportUrl && (
                  <a href={canvaExportUrl} target="_blank" rel="noopener noreferrer" className={styles.linkBtn}>
                    Abrir no Canva <ExternalLink size={12} />
                  </a>
                )}
              </div>
            </>
          ) : (
            <div className={styles.canvaActions}>
              <button type="button" className={styles.linkBtn} onClick={handleExportCanva} disabled={exportandoCanva}>
                {exportandoCanva ? `Exportando (${exportProgress.done}/${exportProgress.total})...` : 'Exportar para o Canva'}
              </button>
            </div>
          )}
        </div>
      )}

      {erro && (
        <div className={styles.alert} role="alert">
          <span>{erro}</span>
          {(erro.includes('CANVA_SESSION_EXPIRED') || erro.includes('Sessão do Canva')) && (
            <button
              type="button"
              onClick={() => router.push('/configuracoes/integracoes?canva_error=session_expired')}
              className={styles.btn}
            >
              Reconectar Canva
            </button>
          )}
        </div>
      )}

      {/* ── Pendências (§13): o que impede de ser final e o que ficou por definir ────────────── */}
      {finalGate && (
        <div role="status" className={styles.alert} data-testid="final-gate">
          {finalGate.blocking.length > 0 && (
            <strong>Rascunho, ainda não é final. </strong>
          )}
          {[...finalGate.blocking, ...finalGate.notes].join(' ')}
        </div>
      )}

      {/* ── Corpo: preview ou fonte ──────────────────────────────────────────── */}
      {/* Precisa de display:flex — os filhos (.previewContent) usam flex:1 pra
          preencher a altura disponível; sem isso viravam blocos comuns e encolhiam
          pro tamanho do próprio conteúdo, empurrando a navegação de slides pra fora. */}
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', position: 'relative' }}>
        {aba === 'preview' ? (
          children
        ) : aba === 'instagram' && htmlDesign ? (
          <div style={{ position: 'absolute', inset: 0, overflow: 'auto', padding: '12px' }}>
            <InstagramPreviewFrame
              content={htmlDesign}
              brandName={brandName}
              activeSlide={slideIndex}
              onSlideChange={onSlideChange}
              motion={hostMotion}
            />
          </div>
        ) : aba === 'video' && htmlDesign ? (
          <div style={{ position: 'absolute', inset: 0, padding: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0b0b0c' }}>
            <RemotionDeckPlayer
              content={htmlDesign}
              motion={hostMotion}
              brandName={brandName}
              autoPlay
              loop
            />
          </div>
        ) : slideEditavel && postId && onSlideCodeSaved ? (
          // html-design com deck persistido: o código é EDITÁVEL — a mesma
          // primitiva que a IA usa (arquivo html/css do slide), sanitizada no
          // servidor. Salvou → o preview atualiza na hora via onSlideCodeSaved.
          <div style={{ position: 'absolute', inset: 0, overflow: 'auto', padding: '10px 12px' }}>
            <SlideCodeEditor
              postId={postId}
              slideIndex={slideIndex}
              slide={slideEditavel}
              onSaved={onSlideCodeSaved}
              maxAreaHeight={400}
            />
          </div>
        ) : (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', flexShrink: 0 }}>
              <span style={{ fontSize: 12, color: 'var(--color-text-muted, #6b7280)' }}>
                Fonte · slide {slideIndex + 1} de {slideCount}
              </span>
              <button
                type="button"
                onClick={() => void copiarFonte()}
                style={{
                  display: 'flex', alignItems: 'center', gap: 5, marginLeft: 'auto',
                  border: '1px solid var(--color-border, rgba(0,0,0,0.12))',
                  borderRadius: 999, padding: '4px 10px', fontSize: 12,
                  background: 'transparent', cursor: 'pointer',
                }}
              >
                {copiado ? <Check size={13} /> : <Copy size={13} />}
                {copiado ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <pre
              style={{
                flex: 1, margin: 0, padding: '0 12px 12px',
                overflow: 'auto', fontSize: 11.5, lineHeight: 1.5,
                fontSizeAdjust: 'none', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                color: 'var(--color-text, #111827)',
              }}
            >
              {fonte}
            </pre>
          </div>
        )}
      </div>

      {hostModalOpen && (
        <PublicHostingModal
          publicSlug={publicSlug}
          autoplay={hostAutoplay}
          showCounter={hostShowCounter}
          onAutoplayChange={setHostAutoplay}
          onShowCounterChange={setHostShowCounter}
          motion={hostMotion}
          onMotionChange={setHostMotion}
          publishing={publishing}
          error={hostErro}
          onPublish={handlePublish}
          onUnpublish={handleUnpublish}
          onClose={() => setHostModalOpen(false)}
        />
      )}
    </div>
  );
}
