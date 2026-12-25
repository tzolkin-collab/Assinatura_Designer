import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  X, Download, PenLine, FileDown, Folder, Send, ExternalLink,
  Loader2, Trash2, Presentation, Image as LucideImage
} from 'lucide-react';
import type { FolderNode, Post } from '@/types';
import { formatPostType } from '@/lib/format/post';
import { PublicHostingInlinePanel } from '@/components/shared/PublicHostingPanel';
import Modal from '@/components/ui/Modal';
import { SlidePreviewList } from './SlidePreviewList';
import {
  extractChatHistory,
  extractPreviewSource,
  extractSessionId,
  extractUsedAssets
} from '@/lib/design/content';
import styles from '../../app/[marca]/galeria/brand-galeria.module.css';

interface PreviewModalProps {
  post: Post;
  onClose: () => void;
  slug: string;
  canEdit: boolean;
  folders: FolderNode[];
  onMoveToFolder: (postId: string, folderId: string | null) => void;
  onDeletePost: (postId: string, e: React.MouseEvent) => void;
  onDownload: (e: React.MouseEvent, url: string, filename: string) => void;
  onDownloadDeck: (e: React.MouseEvent, postId: string, format: 'pdf' | 'zip' | 'html' | 'pptx') => void;
  exportando: { postId: string; formato: string; done: number; total: number } | null;
  onCanvaExport: (post: Post) => void;

  // Publicar apresentação props
  onPublishPresentation: (postId: string, config: { autoplay: boolean; showCounter: boolean }) => Promise<void>;
  onUnpublishPresentation: (postId: string) => Promise<void>;
  publishingHost: boolean;
  hostErro: string | null;
}

export function PreviewModal({
  post,
  onClose,
  slug,
  canEdit,
  folders,
  onMoveToFolder,
  onDeletePost,
  onDownload,
  onDownloadDeck,
  exportando,
  onCanvaExport,
  onPublishPresentation,
  onUnpublishPresentation,
  publishingHost,
  hostErro
}: PreviewModalProps) {
  const [hostAutoplay, setHostAutoplay] = useState(() => !!post.hostingConfig?.autoplay);
  const [hostShowCounter, setHostShowCounter] = useState(() => post.hostingConfig?.showCounter !== false);
  const hostingKey = `${post.id}:${Boolean(post.hostingConfig?.autoplay)}:${post.hostingConfig?.showCounter !== false}`;
  const [prevHostingKey, setPrevHostingKey] = useState(hostingKey);

  if (prevHostingKey !== hostingKey) {
    setPrevHostingKey(hostingKey);
    setHostShowCounter(post.hostingConfig?.showCounter !== false);
    setHostAutoplay(!!post.hostingConfig?.autoplay);
  }

  const preview = useMemo(() => extractPreviewSource(post.content, null), [post.content]);
  const imageUrl = post.previewUrl || (preview?.kind === 'image' ? preview.url : null);
  const htmlContent = preview?.kind === 'html-design' ? preview.content : null;
  const chatHistory = useMemo(() => extractChatHistory(post.content), [post.content]);
  const sessionId = extractSessionId(post.content);
  const usedAssets = useMemo(() => extractUsedAssets(post.content), [post.content]);

  // Calcular proporção real das páginas
  const contentWidth = htmlContent?.width || 1080;
  const contentHeight = htmlContent?.height || 1080;
  const aspectRatio = `${contentWidth} / ${contentHeight}`;

  return (
    <Modal
      onClose={onClose}
      ariaLabelledBy="preview-modal-title"
      overlayClassName={styles.adobeModalOverlay}
      contentClassName={styles.adobeModalContainer}
    >
        {/* Lado Esquerdo: Área de Preview (Fundo Escuro) */}
        <div className={styles.adobePreviewArea}>
          <button type="button" className={styles.adobeCloseBtn} onClick={onClose} aria-label="Fechar prévia">
            <X size={20} />
          </button>

          <div className={styles.adobePreviewWrapper}>
            <SlidePreviewList imageUrl={imageUrl} htmlContent={htmlContent} aspectRatio={aspectRatio} />
          </div>
        </div>

        {/* Lado Direito: Barra de Configurações e Propriedades (Adobe-like) */}
        <div className={styles.adobePanelArea}>
          <div className={styles.adobePanelHeader}>
            <div className={styles.adobeMetaBadge}>
              {formatPostType(post.type, (post.content as { format?: unknown } | null | undefined)?.format)}
            </div>
            <h3 id="preview-modal-title" className={styles.adobePostTitle}>
              {post.name || `Arte ${post.id.split('-')[0]}`}
            </h3>
            <div className={styles.adobePanelMeta}>
              <span>Criado em: {new Date(post.createdAt).toLocaleDateString()}</span>
              <span>ID: {post.id.split('-')[0]}</span>
              {post.createdBy && (
                <span title={post.createdBy.email}>
                  Por: {post.createdBy.name}
                </span>
              )}
            </div>
          </div>

          <div className={styles.adobePanelBody}>
            {/* Seção: Ações Rápidas */}
            {htmlContent && canEdit && (
              <div className={styles.adobePanelSection}>
                <h4 className={styles.adobeSectionTitle}>Editar</h4>
                <Link
                  href={`/${slug}/editor/${post.id}`}
                  className={styles.adobeMainActionBtn}
                  onClick={onClose}
                >
                  <PenLine size={16} />
                  Abrir no Editor
                </Link>
              </div>
            )}

            {/* Seção: Assets da marca usados neste deck */}
            {usedAssets.length > 0 && (
              <div className={styles.adobePanelSection}>
                <h4 className={styles.adobeSectionTitle}>Assets da marca usados ({usedAssets.length})</h4>
                <div className={styles.usedAssetsGrid}>
                  {usedAssets.map((asset) => (
                    <div key={asset.id} className={styles.usedAssetCard} title={asset.name}>
                      <img src={asset.url} alt={asset.name} className={styles.usedAssetThumb} />
                      <span className={styles.usedAssetName}>{asset.name}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Seção: Exportar / Downloads */}
            <div className={styles.adobePanelSection}>
              <h4 className={styles.adobeSectionTitle}>Exportar e baixar</h4>
              <div className={styles.adobeBtnGrid}>
                {imageUrl && (
                  <button
                    className={styles.adobeSecondaryBtn}
                    onClick={(e) => onDownload(e, imageUrl, `post-${post.id}.png`)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <LucideImage size={14} style={{ opacity: 0.7 }} />
                      <span>Baixar imagem (PNG)</span>
                    </div>
                    <Download size={14} style={{ opacity: 0.5 }} />
                  </button>
                )}

                {htmlContent && (
                  <>
                    <button
                      className={styles.adobeSecondaryBtn}
                      onClick={(e) => onDownloadDeck(e, post.id, 'pptx')}
                      disabled={exportando !== null}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Presentation size={14} style={{ opacity: 0.7 }} />
                        <span>Apresentação (PPTX)</span>
                      </div>
                      {exportando?.postId === post.id && exportando.formato === 'pptx' ? (
                        <Loader2 size={14} className={styles.spin} />
                      ) : (
                        <Download size={14} style={{ opacity: 0.5 }} />
                      )}
                    </button>
                    <button
                      className={styles.adobeSecondaryBtn}
                      onClick={(e) => onDownloadDeck(e, post.id, 'pdf')}
                      disabled={exportando !== null}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <FileDown size={14} style={{ opacity: 0.7 }} />
                        <span>Documento (PDF)</span>
                      </div>
                      {exportando?.postId === post.id && exportando.formato === 'pdf' ? (
                        <Loader2 size={14} className={styles.spin} />
                      ) : (
                        <Download size={14} style={{ opacity: 0.5 }} />
                      )}
                    </button>
                    <button
                      className={styles.adobeSecondaryBtn}
                      onClick={(e) => onDownloadDeck(e, post.id, 'zip')}
                      disabled={exportando !== null}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Folder size={14} style={{ opacity: 0.7 }} />
                        <span>Imagens separadas (ZIP)</span>
                      </div>
                      {exportando?.postId === post.id && exportando.formato === 'zip' ? (
                        <Loader2 size={14} className={styles.spin} />
                      ) : (
                        <Download size={14} style={{ opacity: 0.5 }} />
                      )}
                    </button>
                    {htmlContent && (
                      <button
                        className={styles.adobeSecondaryBtn}
                        onClick={(e) => onDownloadDeck(e, post.id, 'html')}
                        disabled={exportando !== null}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <FileDown size={14} style={{ opacity: 0.7 }} />
                          <span>Código-fonte (HTML)</span>
                        </div>
                        {exportando?.postId === post.id && exportando.formato === 'html' ? (
                          <Loader2 size={14} className={styles.spin} />
                        ) : (
                          <Download size={14} style={{ opacity: 0.5 }} />
                        )}
                      </button>
                    )}
                    <button
                      className={styles.adobeSecondaryBtn}
                      onClick={(e) => {
                        e.stopPropagation();
                        onCanvaExport(post);
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Send size={14} style={{ opacity: 0.7 }} />
                        <span>Exportar para o Canva</span>
                      </div>
                      <ExternalLink size={14} style={{ opacity: 0.5 }} />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Seção: Publicar apresentação */}
            {htmlContent && (
              <div className={styles.adobePanelSection}>
                <h4 className={styles.adobeSectionTitle}>Publicar apresentação</h4>
                <PublicHostingInlinePanel
                  publicSlug={post.publicSlug ?? null}
                  autoplay={hostAutoplay}
                  showCounter={hostShowCounter}
                  onAutoplayChange={setHostAutoplay}
                  onShowCounterChange={setHostShowCounter}
                  publishing={publishingHost}
                  error={hostErro}
                  onPublish={() => onPublishPresentation(post.id, { autoplay: hostAutoplay, showCounter: hostShowCounter })}
                  onUnpublish={() => onUnpublishPresentation(post.id)}
                />
              </div>
            )}

            {/* Seção: Organização e Pastas */}
            {canEdit && (
              <div className={styles.adobePanelSection}>
                <h4 className={styles.adobeSectionTitle}>Organizar</h4>
                <div className={styles.adobeFolderRow}>
                  <span className={styles.adobeLabel}>Pasta destino:</span>
                  <select
                    className={styles.folderSelect}
                    value={post.folderId || ''}
                    onChange={(e) => onMoveToFolder(post.id, e.target.value || null)}
                  >
                    <option value="">Sem pasta</option>
                    {folders.map(f => (
                      <option key={f.id} value={f.id}>{f.name}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Seção: Histórico de Conversa com IA */}
            {chatHistory.length > 0 && (
              <div className={styles.adobePanelSection}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <h4 className={styles.adobeSectionTitle} style={{ margin: 0 }}>Histórico</h4>
                  {sessionId && (
                    <Link
                      href={`/${slug}/fabrica?sessionId=${encodeURIComponent(sessionId)}`}
                      className={styles.adobeInlineLink}
                      onClick={onClose}
                    >
                      <ExternalLink size={12} />
                      Continuar chat
                    </Link>
                  )}
                </div>
                <div className={styles.adobeChatHistoryList}>
                  {chatHistory.map((message, index) => (
                    <div key={index} className={styles.adobeChatItem}>
                      <span className={styles.adobeChatItemRole} data-role={message.role}>{message.role}</span>
                      <p className={styles.adobeChatItemText}>{message.content}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Seção: Perigo */}
            {canEdit && (
              <div className={styles.adobePanelSection} style={{ marginTop: 'auto', borderTop: '1px solid rgba(0, 0, 0, 0.08)', paddingTop: '16px' }}>
                <button
                  className={styles.adobeDangerBtn}
                  onClick={(e) => onDeletePost(post.id, e)}
                >
                  <Trash2 size={14} />
                  Excluir Arte
                </button>
              </div>
            )}

          </div>
        </div>

    </Modal>
  );
}
