'use client';

import { useState, useEffect, useCallback } from 'react';
import { ExternalLink, Loader2, Check, Square, Search, ChevronLeft, Folder, File } from 'lucide-react';
import { api } from '@/lib/api/client';
import { formatFileSize } from '@/lib/format/bytes';
import { ConnectorPopupShell } from './ConnectorPopupShell';
import { showToast } from '@/components/ui/AppFeedbackProvider';
import styles from './ConnectorPopup.module.css';

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  thumbnailLink?: string | null;
  webViewLink?: string | null;
  webContentLink?: string | null;
  size?: number | null;
  modifiedTime?: string | null;
}

interface Props {
  onClose: () => void;
  onInject: (text: string, attachments?: Array<{ name: string; mimeType: string; dataBase64: string }>) => void;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

export function DrivePopup({ onClose, onInject }: Props) {
  const [status, setStatus] = useState<'loading' | 'connected' | 'disconnected' | 'error'>('loading');
  const [files, setFiles] = useState<DriveFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [downloading, setDownloading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [folderStack, setFolderStack] = useState<Array<{ id: string; name: string }>>([]);

  const currentFolderId = folderStack.length > 0 ? folderStack[folderStack.length - 1]!.id : undefined;

  const loadFiles = useCallback(async (folderId?: string, q?: string) => {
    setLoadingFiles(true);
    try {
      const params = new URLSearchParams();
      if (folderId) params.set('folderId', folderId);
      if (q) params.set('q', q);
      const qs = params.toString();
      const d = await api.get<DriveFile[]>(`/google/files${qs ? `?${qs}` : ''}`);
      setFiles(Array.isArray(d) ? d : []);
    } catch {
      setFiles([]);
    } finally {
      setLoadingFiles(false);
    }
  }, []);

  useEffect(() => {
    api.get<{ connected?: boolean }>('/google/status')
      .then((d) => {
        if (!d.connected) {
          setStatus('disconnected');
          return;
        }
        setStatus('connected');
        loadFiles();
      })
      .catch(() => setStatus('error'));
  }, [loadFiles]);

  // Reload on folder or search changes
  useEffect(() => {
    if (status !== 'connected') return;
    const timeout = setTimeout(() => {
      loadFiles(currentFolderId, searchQuery || undefined);
    }, searchQuery ? 400 : 0);
    return () => clearTimeout(timeout);
  }, [currentFolderId, searchQuery, status, loadFiles]);

  const handleConnectDrive = async () => {
    try {
      const data = await api.get<{ url?: string }>('/google/auth-url');
      if (data.url) {
        window.location.href = data.url;
      } else {
        showToast('Não foi possível obter a URL de autenticação do Google Drive.', 'error');
      }
    } catch (err) {
      console.error(err);
      showToast('Falha ao iniciar conexão com Google Drive.', 'error');
    }
  };

  const openFolder = (file: DriveFile) => {
    setFolderStack((prev) => [...prev, { id: file.id, name: file.name }]);
    setSelectedFiles(new Set());
    setSearchQuery('');
  };

  const goBack = () => {
    setFolderStack((prev) => prev.slice(0, -1));
    setSelectedFiles(new Set());
    setSearchQuery('');
  };

  const toggleFile = (id: string) => {
    setSelectedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const injectSelected = async () => {
    const selected = files.filter((f) => selectedFiles.has(f.id));
    if (selected.length === 0) return;

    setDownloading(true);
    const textParts = ['[Arquivos importados do Google Drive]'];
    const attachments: Array<{ name: string; mimeType: string; dataBase64: string }> = [];

    try {
      for (const file of selected) {
        textParts.push(`- ${file.name} (${file.mimeType})`);

        const isMedia = file.mimeType.startsWith('image/') || file.mimeType.startsWith('video/');
        if (isMedia) {
          try {
            const downloaded = await api.get<{ name: string; mimeType: string; dataBase64: string }>(
              `/google/files/${file.id}/download`,
            );
            if (downloaded?.dataBase64) {
              attachments.push(downloaded);
            }
          } catch (err) {
            console.warn(`[DrivePopup] Falha ao baixar ${file.name}:`, err);
          }
        }
      }

      onInject(textParts.join('\n'), attachments);
      onClose();
    } catch (err) {
      console.error(err);
      showToast('Erro ao processar arquivos do Drive.', 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <ConnectorPopupShell
      title="Google Drive"
      badgeColor="#e8f0fe"
      badgeIcon={<img src="/icons/google-drive.svg" width={15} height={15} alt="" />}
      wide
      status={status}
      errorMessage="Falha ao conectar com a API do Google Drive. Verifique se o backend está ativo."
      disconnectedContent={
        <>
          <img src="/icons/google-drive.svg" width={32} height={32} alt="" style={{ opacity: 0.6 }} />
          <p className={styles.centerText}>
            Para trazer mídias e contextos de marcas diretamente do Google Drive, conecte sua conta do Google.
          </p>
          <button className={styles.connectBtn} onClick={handleConnectDrive}>
            Conectar Google Drive
          </button>
        </>
      }
      onClose={onClose}
    >
      <div className={styles.content}>
        <div className={styles.toolbar}>
          {folderStack.length > 0 && (
            <button className={styles.backBtn} onClick={goBack} title="Voltar">
              <ChevronLeft size={14} />
            </button>
          )}
          <div className={styles.searchWrap}>
            <Search size={13} style={{ color: 'var(--color-text-tertiary)', flexShrink: 0 }} />
            <input
              className={styles.searchInput}
              placeholder={folderStack.length > 0 ? `Buscar em "${folderStack[folderStack.length - 1]!.name}"` : 'Buscar no Drive...'}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        </div>

        {folderStack.length > 0 && (
          <div className={styles.breadcrumb}>
            <span className={styles.breadcrumbItem} onClick={() => { setFolderStack([]); setSearchQuery(''); }}>
              Meu Drive
            </span>
            {folderStack.map((f, i) => (
              <span key={f.id} style={{ display: 'inline-flex', alignItems: 'center' }}>
                <span className={styles.breadcrumbSep}>/</span>
                <span
                  className={i === folderStack.length - 1 ? styles.breadcrumbActive : styles.breadcrumbItem}
                  onClick={() => { setFolderStack((prev) => prev.slice(0, i + 1)); setSearchQuery(''); }}
                >
                  {f.name}
                </span>
              </span>
            ))}
          </div>
        )}

        <div className={`${styles.list} ${styles.listTwoCol}`}>
          {loadingFiles ? (
            <div className={`${styles.center} ${styles.spanAll}`}>
              <Loader2 size={18} className={styles.spin} style={{ color: 'var(--color-text-tertiary)' }} />
            </div>
          ) : files.length === 0 ? (
            <p className={`${styles.emptyState} ${styles.spanAll}`}>
              {searchQuery ? 'Nenhum resultado encontrado.' : 'Nenhum arquivo encontrado nesta pasta.'}
            </p>
          ) : (
            files.map((file) => {
              const isSelected = selectedFiles.has(file.id);
              const isFolder = file.mimeType === 'application/vnd.google-apps.folder';

              return (
                <button
                  key={file.id}
                  className={`${styles.listItem} ${isSelected ? styles.listItemSelected : ''}`}
                  onClick={() => isFolder ? openFolder(file) : toggleFile(file.id)}
                >
                  <div className={styles.listItemMain}>
                    {file.thumbnailLink && !isFolder ? (
                      <img
                        src={file.thumbnailLink}
                        alt=""
                        className={styles.listItemThumb}
                        onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }}
                      />
                    ) : (
                      <span className={styles.listItemIcon}>
                        {isFolder
                          ? <Folder size={17} style={{ color: '#f6b93b' }} fill="#fce8b8" />
                          : <File size={17} style={{ color: 'var(--color-text-tertiary)' }} />}
                      </span>
                    )}
                    <div className={styles.listItemText}>
                      <span className={styles.listItemName}>{file.name}</span>
                      <span className={styles.listItemMeta}>
                        {isFolder ? 'Pasta' : [file.size ? formatFileSize(file.size) : '', formatDate(file.modifiedTime)].filter(Boolean).join(' · ')}
                      </span>
                    </div>
                  </div>
                  {isFolder ? (
                    <ChevronLeft size={14} style={{ color: 'var(--color-text-tertiary)', transform: 'rotate(180deg)', flexShrink: 0 }} />
                  ) : (
                    <div className={styles.listItemActions}>
                      {file.webViewLink && (
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={styles.externalLink}
                          title="Abrir no Drive"
                        >
                          <ExternalLink size={13} />
                        </a>
                      )}
                      <div className={`${styles.checkIcon} ${isSelected ? styles.checkIconSelected : ''}`}>
                        {isSelected ? <Check size={16} /> : <Square size={16} style={{ opacity: 0.35 }} />}
                      </div>
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>

        <div className={styles.footer}>
          <span className={styles.footerHint}>
            {selectedFiles.size > 0 ? `${selectedFiles.size} selecionado(s)` : 'Selecione arquivos para importar'}
          </span>
          <div className={styles.btnRow}>
            <button className={styles.btnSecondary} onClick={onClose} disabled={downloading}>
              Cancelar
            </button>
            <button
              className={styles.btnPrimary}
              disabled={selectedFiles.size === 0 || downloading}
              onClick={injectSelected}
            >
              {downloading && <Loader2 size={13} className={styles.spin} />}
              {downloading ? 'Baixando...' : 'Importar'}
            </button>
          </div>
        </div>
      </div>
    </ConnectorPopupShell>
  );
}
