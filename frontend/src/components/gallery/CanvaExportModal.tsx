import React, { useMemo } from 'react';
import { X, Loader2 } from 'lucide-react';
import type { Post } from '@/types';
import { extractPreviewSource } from '@/lib/design/content';
import Modal from '@/components/ui/Modal';
import { SlidePreviewList } from './SlidePreviewList';
import styles from '../../app/[marca]/galeria/brand-galeria.module.css';

interface CanvaExportModalProps {
  post: Post;
  onClose: () => void;
  canvaFormat: 'png' | 'pptx' | 'html';
  setCanvaFormat: (format: 'png' | 'pptx' | 'html') => void;
  exportando: { postId: string; formato: string; done: number; total: number } | null;
  exportandoCanva: { postId: string; done: number; total: number } | null;
  onExecutarCanvaExport: (e: React.MouseEvent) => void;
}

export function CanvaExportModal({
  post,
  onClose,
  canvaFormat,
  setCanvaFormat,
  exportando,
  exportandoCanva,
  onExecutarCanvaExport
}: CanvaExportModalProps) {
  const preview = useMemo(() => extractPreviewSource(post.content, null), [post.content]);
  const imageUrl = post.previewUrl || (preview?.kind === 'image' ? preview.url : null);
  const htmlContent = preview?.kind === 'html-design' ? preview.content : null;

  // Calcular proporção real das páginas
  const contentWidth = htmlContent?.width || 1080;
  const contentHeight = htmlContent?.height || 1080;
  const aspectRatio = `${contentWidth} / ${contentHeight}`;

  const isRunningExport = exportandoCanva?.postId === post.id
    || (exportando?.postId === post.id && exportando.formato === 'html');

  return (
    <Modal
      onClose={onClose}
      disableClose={isRunningExport}
      ariaLabelledBy="canva-export-modal-title"
      overlayClassName={styles.canvaModalOverlay}
      contentClassName={styles.canvaModalContainer}
    >
      {/* Lado Esquerdo: Área de Preview (Fundo Escuro com Scroll) */}
      <div className={styles.adobePreviewArea}>
        <button
          type="button"
          className={styles.adobeCloseBtn}
          onClick={() => { if (!isRunningExport) onClose(); }}
          disabled={isRunningExport}
          aria-label="Fechar"
        >
          <X size={20} />
        </button>

        <div className={styles.adobePreviewWrapper}>
          <SlidePreviewList imageUrl={imageUrl} htmlContent={htmlContent} aspectRatio={aspectRatio} />
        </div>
      </div>

      {/* Lado Direito: Opções de Exportação Canva */}
      <div className={styles.adobePanelArea} style={{ width: '420px' }}>
        <div className={styles.adobePanelHeader}>
          <div className={styles.adobeMetaBadge}>Canva Connect</div>
          <h3 id="canva-export-modal-title" className={styles.adobePostTitle}>Exportar / Baixar Design</h3>
          <p style={{ fontSize: '13px', color: 'var(--color-text-secondary)', margin: '4px 0 0 0' }}>
            Envie a arte para o Canva ou baixe o arquivo para editar localmente.
          </p>
        </div>

        <div className={styles.adobePanelBody}>
          <div className={styles.adobePanelSection}>
            <h4 className={styles.adobeSectionTitle}>Enviar para o Canva</h4>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* PNG Card */}
              <label
                className={styles.canvaFormatCard}
                data-selected={canvaFormat === 'png'}
              >
                <input
                  type="radio"
                  name="canva-export-format"
                  className={styles.canvaFormatCardRadio}
                  checked={canvaFormat === 'png'}
                  onChange={() => { if (!isRunningExport) setCanvaFormat('png'); }}
                  disabled={isRunningExport}
                />
                <div>
                  <div className={styles.canvaFormatCardTitle}>Imagem PNG (Automático)</div>
                  <div className={styles.canvaFormatCardDesc}>
                    Envia os slides renderizados como imagens de alta resolução direto para a sua conta do Canva, unidos num design multipágina. Fiel ao visual, mas o texto vira pixel — não dá pra editar depois.
                  </div>
                </div>
              </label>

              {/* PPTX Card — caminho editável via Design Import API */}
              {htmlContent && (
                <label
                  className={styles.canvaFormatCard}
                  data-selected={canvaFormat === 'pptx'}
                >
                  <input
                    type="radio"
                    name="canva-export-format"
                    className={styles.canvaFormatCardRadio}
                    checked={canvaFormat === 'pptx'}
                    onChange={() => { if (!isRunningExport) setCanvaFormat('pptx'); }}
                    disabled={isRunningExport}
                  />
                  <div>
                    <div className={styles.canvaFormatCardTitle}>Apresentação PPTX (Editável, Automático)</div>
                    <div className={styles.canvaFormatCardDesc}>
                      Gera um PowerPoint e importa direto no Canva como design estático, mantendo os textos editáveis. Funções JavaScript e links não são aceitos pela API do Canva e são descartados na importação.
                    </div>
                  </div>
                </label>
              )}
            </div>
          </div>

          {/* Progresso ou Instruções */}
          {isRunningExport && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', backgroundColor: 'var(--color-bg-secondary)', borderRadius: 'var(--radius-md)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600 }}>
                <Loader2 size={16} className={styles.spin} />
                <span>Gerando arquivos e exportando...</span>
              </div>
              {exportando && (
                <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                  Processado: {exportando.done} de {exportando.total} slides
                </div>
              )}
              {exportandoCanva && (
                <div style={{ fontSize: '12px', color: 'var(--color-text-secondary)' }}>
                  Enviado: {exportandoCanva.done} de {exportandoCanva.total} slides para o Canva
                </div>
              )}
            </div>
          )}

          <div style={{ marginTop: 'auto', display: 'flex', gap: '12px' }}>
            <button
              type="button"
              className={styles.adobeDangerBtn}
              style={{ border: '1px solid var(--color-border)', color: 'var(--color-text)' }}
              onClick={onClose}
              disabled={isRunningExport}
            >
              Cancelar
            </button>
            <button
              type="button"
              className={styles.adobeMainActionBtn}
              onClick={onExecutarCanvaExport}
              disabled={isRunningExport}
            >
              {isRunningExport
                ? 'Processando...'
                : canvaFormat === 'html'
                  ? 'Baixar arquivo'
                  : 'Exportar para o Canva'}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
