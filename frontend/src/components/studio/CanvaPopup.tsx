'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { Loader2, ImageOff, Search, AlertCircle } from 'lucide-react';
import { api } from '@/lib/api/client';
import { ConnectorPopupShell } from './ConnectorPopupShell';
import { showToast } from '@/components/ui/AppFeedbackProvider';
import styles from './ConnectorPopup.module.css';

export interface CanvaDesign {
  id: string;
  title?: string;
  urls?: {
    edit_url?: string;
    view_url?: string;
  };
  thumbnail?: {
    url?: string;
  };
  page_count?: number;
  updated_at?: number;
}

interface Props {
  onClose: () => void;
  onInject: (text: string) => void;
  /** Quando fornecido, o clique num design chama isto em vez de injetar texto
   *  no chat — usado fora da Fábrica (ex: biblioteca de mídia, que importa o
   *  design escolhido pro pool de assets em vez de referenciá-lo em conversa).
   *  O popup espera a Promise: mostra o spinner NO card clicado e só fecha
   *  sozinho se der certo — erro fica visível pro usuário tentar de novo. */
  onSelectDesign?: (design: CanvaDesign) => Promise<void> | void;
  /** Opção de quem abriu o popup, mostrada acima da grade (ex.: "importar como referência"). */
  note?: React.ReactNode;
}

function formatUpdated(unixSeconds: number | undefined): string {
  if (!unixSeconds) return '';
  const d = new Date(unixSeconds * 1000);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export function CanvaPopup({ onClose, onInject, onSelectDesign, note }: Props) {
  const [status, setStatus] = useState<'loading' | 'connected' | 'disconnected' | 'error'>('loading');
  const [designs, setDesigns] = useState<CanvaDesign[]>([]);
  const [loadingDesigns, setLoadingDesigns] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [continuation, setContinuation] = useState<string | undefined>(undefined);
  const [search, setSearch] = useState('');
  const [importingId, setImportingId] = useState<string | null>(null);
  const [errorId, setErrorId] = useState<string | null>(null);

  const fetchDesigns = useCallback(async (query: string, cont?: string) => {
    const params = new URLSearchParams();
    if (query) params.set('query', query);
    if (cont) params.set('continuation', cont);
    const qs = params.toString();
    return api.get<{ designs?: CanvaDesign[]; continuation?: string }>(`/canva/designs${qs ? `?${qs}` : ''}`);
  }, []);

  const loadFirstPage = useCallback((query: string) => {
    setLoadingDesigns(true);
    setErrorId(null);
    fetchDesigns(query)
      .then((d) => {
        setDesigns(d.designs ?? []);
        setContinuation(d.continuation);
        setStatus('connected');
      })
      .catch(() => setStatus('error'))
      .finally(() => setLoadingDesigns(false));
  }, [fetchDesigns]);

  useEffect(() => {
    api.get<{ connected?: boolean }>('/canva/status')
      .then((d) => {
        if (!d.connected) {
          setStatus('disconnected');
          return;
        }
        loadFirstPage('');
      })
      .catch(() => setStatus('error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Busca com debounce — refaz a primeira página a cada digitação, como Drive/Asana.
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (status !== 'connected' && status !== 'loading') return;
    if (status === 'loading') return;
    clearTimeout(searchDebounce.current);
    searchDebounce.current = setTimeout(() => loadFirstPage(search), 350);
    return () => clearTimeout(searchDebounce.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const loadMore = async () => {
    if (!continuation || loadingMore) return;
    setLoadingMore(true);
    try {
      const d = await fetchDesigns(search, continuation);
      setDesigns((prev) => [...prev, ...(d.designs ?? [])]);
      setContinuation(d.continuation);
    } catch {
      // silencioso: o botão "carregar mais" continua disponível pra nova tentativa
    } finally {
      setLoadingMore(false);
    }
  };

  const handleConnectCanva = async () => {
    try {
      const data = await api.get<{ authUrl?: string }>('/canva/auth-url');
      if (data.authUrl) {
        window.location.href = data.authUrl;
      } else {
        showToast('Não foi possível obter a URL de autenticação do Canva.', 'error');
      }
    } catch (err) {
      console.error(err);
      showToast('Falha ao iniciar conexão com Canva.', 'error');
    }
  };

  const handleSelectDesign = async (design: CanvaDesign) => {
    if (importingId) return; // um import por vez
    if (!onSelectDesign) {
      const editUrl = design.urls?.edit_url || design.urls?.view_url || '';
      const text = `[Contexto Canva]\nDesign: "${design.title || 'Sem título'}"\nID: ${design.id}\nLink: ${editUrl}`;
      onInject(text);
      onClose();
      return;
    }

    setImportingId(design.id);
    setErrorId(null);
    try {
      await onSelectDesign(design);
      onClose();
    } catch (err) {
      console.error('[CanvaPopup] Falha ao importar design:', err);
      setErrorId(design.id);
    } finally {
      setImportingId(null);
    }
  };

  return (
    <ConnectorPopupShell
      title="Canva"
      badgeColor="#f2ecff"
      badgeIcon={<img src="/icons/canva.svg" width={16} height={16} alt="" />}
      wide
      status={status}
      errorMessage="Erro ao carregar o Canva. Tente novamente mais tarde."
      disconnectedContent={
        <>
          <img src="/icons/canva.svg" width={32} height={32} alt="" style={{ opacity: 0.6 }} />
          <p className={styles.centerText}>Você ainda não conectou sua conta do Canva individual.</p>
          <button className={styles.connectBtn} onClick={handleConnectCanva}>
            Conectar Canva
          </button>
        </>
      }
      onClose={onClose}
    >
      <div className={styles.content}>
        <div className={styles.toolbar}>
          <div className={styles.searchWrap}>
            <Search size={13} style={{ color: 'var(--color-text-tertiary)', flexShrink: 0 }} />
            <input
              className={styles.searchInput}
              placeholder="Buscar nos seus designs..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {loadingDesigns ? (
          <div className={styles.center}>
            <Loader2 size={20} className={styles.spin} style={{ color: 'var(--color-text-tertiary)' }} />
          </div>
        ) : designs.length === 0 ? (
          <div className={styles.center}>
            <p className={styles.centerText}>
              {search ? 'Nenhum design encontrado para essa busca.' : 'Nenhum design recente encontrado no seu Canva.'}
            </p>
          </div>
        ) : (
          <>
            {note}
            <p className={styles.sectionLabel}>
              {onSelectDesign ? 'Selecione um design para importar' : 'Selecione um design para contexto'}
            </p>
            <div className={styles.grid}>
              {designs.map((design) => {
                const isImporting = importingId === design.id;
                const hasError = errorId === design.id;
                return (
                  <button
                    key={design.id}
                    className={styles.gridItem}
                    onClick={() => handleSelectDesign(design)}
                    title={design.title || 'Sem título'}
                    disabled={importingId !== null}
                    style={hasError ? { borderColor: 'var(--color-error)' } : undefined}
                  >
                    <div style={{ position: 'relative', width: '100%' }}>
                      {design.thumbnail?.url ? (
                        <img src={design.thumbnail.url} alt="" className={styles.gridThumb} />
                      ) : (
                        <div className={styles.gridThumbFallback}>
                          <ImageOff size={20} />
                        </div>
                      )}
                      {isImporting && (
                        <div style={OVERLAY_SPINNER}>
                          <Loader2 size={20} className={styles.spin} style={{ color: '#fff' }} />
                        </div>
                      )}
                      {hasError && !isImporting && (
                        <div style={{ ...OVERLAY_SPINNER, background: 'rgba(224,0,0,0.75)' }}>
                          <AlertCircle size={20} style={{ color: '#fff' }} />
                        </div>
                      )}
                    </div>
                    <div className={styles.gridInfo}>
                      <div className={styles.gridName}>{design.title || 'Sem título'}</div>
                      {(design.page_count || design.updated_at) && (
                        <div style={{ fontSize: 10, color: 'var(--color-text-tertiary)', marginTop: 2 }}>
                          {[design.page_count ? `${design.page_count} pág.` : '', formatUpdated(design.updated_at)].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {hasError && (
                        <div style={{ fontSize: 10, color: 'var(--color-error)', marginTop: 2 }}>
                          Falhou — toque para tentar de novo
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            {continuation && (
              <div style={{ padding: '0 16px 12px' }}>
                <button className={styles.btnGhostFull} onClick={loadMore} disabled={loadingMore}>
                  {loadingMore && <Loader2 size={13} className={styles.spin} />}
                  {loadingMore ? 'Carregando...' : 'Carregar mais designs'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </ConnectorPopupShell>
  );
}

const OVERLAY_SPINNER: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.55)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};
