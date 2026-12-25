'use client';

import { useParams } from 'next/navigation';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import { Download, Loader2, Maximize2, FolderPlus, ChevronRight, ChevronDown, Trash2, LayoutGrid, List, Sparkles, MessageSquareText, Edit3, PenLine, Send, Presentation, Globe, Search, FolderOpen } from 'lucide-react';
import Link from 'next/link';
import { INSTAGRAM_CREATE_LINKS, createHref, newPieceHref } from '@/lib/studio/createLinks';
import Image from 'next/image';
import styles from './brand-galeria.module.css';
import { PreviewModal } from '../../../components/gallery/PreviewModal';
import { CanvaExportModal } from '../../../components/gallery/CanvaExportModal';
import { ChatHistoryModal } from '../../../components/gallery/ChatHistoryModal';
import { FolderModal } from '../../../components/gallery/FolderModal';
import { showToast, confirmAction } from '@/components/ui/AppFeedbackProvider';

import { useBrandPosts, useBrand, type Post } from '@/hooks';
import type { FolderNode } from '@/types';
import { Fragment, useState, useEffect, useMemo } from 'react';
import { api, getApiErrorMessage } from '@/lib/api/client';
import { exportPostToCanva } from '@/lib/api/canvaExport';
import { collectFolderSubtree, groupFoldersByParent } from '@/lib/brand/folderTree';
import { formatPostType } from '@/lib/format/post';
import { exportarDeck, type DeckFileFormat } from '@/lib/design/deckFile';
import { publishPost, unpublishPost } from '@/lib/design/presentationHosting';
import { useBrandPermissions } from '@/hooks/useBrandPermissions';
import { extractChatHistory, extractDimensions, extractPreviewSource, extractSessionId, getAspectRatioTag, type FabricaChatHistoryMessage } from '@/lib/design/content';
import dynamic from 'next/dynamic';
import { artesDaPasta, caminhoDaPasta, resumoDaPasta } from './pastas';
import { FolderTile } from '@/components/gallery/FolderTile';
const HtmlSlideRenderer = dynamic(() => import('@/components/design-document/HtmlSlideRenderer'), { ssr: false });

function pluralSlides(n: number) {
  return `${n} ${n === 1 ? 'slide' : 'slides'}`;
}

/** "24 ago" no ano corrente, "24 ago 2025" nos anteriores. */
function formatDay(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  const month = d.toLocaleDateString('pt-BR', { month: 'short' }).split('.').join('');
  return `${d.getDate()} ${month}${sameYear ? '' : ` ${d.getFullYear()}`}`;
}

export default function BrandGaleriaPage() {
  const params = useParams();
  const slug = params.marca as string;
  const marca = decodeURIComponent(slug);
  const { posts, loading, error, mutate } = useBrandPosts(slug, { view: 'gallery' });
  const { brand } = useBrand(slug);
  const [activePreviewPost, setActivePreviewPost] = useState<Post | null>(null);
  const [openingPostId, setOpeningPostId] = useState<string | null>(null);

  // A lista da Galeria é leve (só a capa de cada post). Preview e histórico precisam do post
  // inteiro, então ele é buscado ao abrir. Post que já veio completo abre direto.
  const fetchFullPost = async (post: Post): Promise<Post> => {
    if (!post.light) return post;
    const full = await api.get<Post>(`/posts/${post.id}`);
    return { ...post, ...full, light: false };
  };

  const openChatHistory = async (post: Post) => {
    try {
      const full = await fetchFullPost(post);
      setChatHistoryPreview({
        sessionId: extractSessionId(full.content),
        messages: extractChatHistory(full.content),
        postLabel: `Arte ${post.id.split('-')[0]}`,
      });
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Não consegui abrir o histórico da conversa.'), 'error');
    }
  };

  const openPreview = async (post: Post) => {
    if (openingPostId) return;
    setOpeningPostId(post.id);
    setHostErro(null);
    try {
      setActivePreviewPost(await fetchFullPost(post));
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Não consegui abrir a apresentação.'), 'error');
    } finally {
      setOpeningPostId(null);
    }
  };

  // Publicar apresentação — link público navegável, diferente dos downloads.
  const [publishingHost, setPublishingHost] = useState(false);
  const [hostErro, setHostErro] = useState<string | null>(null);

  const publishPostWithMutate = async (postId: string, config: { autoplay: boolean; showCounter: boolean }) => {
    setPublishingHost(true);
    setHostErro(null);
    try {
      const result = await publishPost(postId, config);
      setActivePreviewPost((prev) => prev && prev.id === postId ? { ...prev, publicSlug: result.publicSlug, publishedAt: result.publishedAt } : prev);
      if (mutate) mutate();
    } catch (err) {
      setHostErro(getApiErrorMessage(err, 'Falha ao publicar a apresentação.'));
    } finally {
      setPublishingHost(false);
    }
  };

  const unpublishPostWithMutate = async (postId: string) => {
    setPublishingHost(true);
    setHostErro(null);
    try {
      await unpublishPost(postId);
      setActivePreviewPost((prev) => prev && prev.id === postId ? { ...prev, publicSlug: null, publishedAt: null } : prev);
      if (mutate) mutate();
    } catch (err) {
      setHostErro(getApiErrorMessage(err, 'Falha ao despublicar.'));
    } finally {
      setPublishingHost(false);
    }
  };

  const handleExecutarCanvaExportWrapper = async (e: React.MouseEvent) => {
    e.preventDefault();
    if (!activeCanvaExportPost) return;
    if (canvaFormat === 'png') {
      await handleExportCanva(e, activeCanvaExportPost.id);
      return;
    }
    if (canvaFormat === 'pptx') {
      setExportandoCanva({ postId: activeCanvaExportPost.id, done: 0, total: 0 });
      try {
        const resultado = await exportPostToCanva(activeCanvaExportPost.id, {
          mode: 'pptx',
          onProgress: (done, total) => setExportandoCanva({ postId: activeCanvaExportPost.id, done, total }),
        });
        if (resultado.designUrl) {
          window.open(resultado.designUrl, '_blank', 'noopener');
        }
        showToast('Design editável criado no Canva!', 'success');
        setActiveCanvaExportPost(null);
      } catch (err) {
        console.error('[export canva pptx]', err);
        showToast(getApiErrorMessage(err, 'Não consegui exportar para o Canva.'), 'error');
      } finally {
        setExportandoCanva(null);
      }
      return;
    }
    try {
      await exportarDeck(
        activeCanvaExportPost.id,
        canvaFormat,
        (done, total) => setExportando({ postId: activeCanvaExportPost.id, formato: canvaFormat, done, total }),
        {}
      );
    } catch (err) {
      console.error(err);
      showToast('Não consegui exportar o arquivo.', 'error');
    } finally {
      setExportando(null);
    }
  };

  const [activeCanvaExportPost, setActiveCanvaExportPost] = useState<Post | null>(null);
  const [canvaFormat, setCanvaFormat] = useState<'png' | 'pptx' | 'html'>('png');
  const [chatHistoryPreview, setChatHistoryPreview] = useState<{ sessionId: string | null; messages: FabricaChatHistoryMessage[]; postLabel: string } | null>(null);

  const [folders, setFolders] = useState<FolderNode[]>([]);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  // Pasta que vai receber a nova subpasta (null = criar na raiz).
  const [newFolderParentId, setNewFolderParentId] = useState<string | null>(null);

  const { can, hint } = useBrandPermissions();
  const canEdit = can('edit-design');
  
  // Renomear post
  const [renamingPostId, setRenamingPostId] = useState<string | null>(null);
  const [newPostName, setNewPostName] = useState('');

  const handleRenamePost = async (e: React.FormEvent, postId: string) => {
    e.preventDefault();
    if (!newPostName.trim()) return;
    try {
      await api.put(`/posts/${postId}`, { name: newPostName });
      setRenamingPostId(null);
      setNewPostName('');
      if (mutate) mutate();
    } catch (err) {
      console.error('Failed to rename post', err);
    }
  };

  const [showFolderModal, setShowFolderModal] = useState(false);
  
  const [draggedPostId, setDraggedPostId] = useState<string | null>(null);
  const [draggedFolderId, setDraggedFolderId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [activeBundle, setActiveBundle] = useState<'PRESENTATION' | 'DESIGNS'>('PRESENTATION');
  const [activeFormat, setActiveFormat] = useState<'all' | '1:1' | '3:4' | '4:5' | '16:9' | '9:16'>('all');

  // Um export por vez: cada slide é um render de chromium no servidor: deixar o
  // usuário disparar cinco decks juntos só derrubaria os cinco.
  const [exportando, setExportando] = useState<
    { postId: string; formato: DeckFileFormat; done: number; total: number } | null
  >(null);

  // Export Canva também é um job na fila — mesmo padrão do deck, um por vez.
  const [exportandoCanva, setExportandoCanva] = useState<
    { postId: string; done: number; total: number } | null
  >(null);

  // Renomear pasta
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renamingFolderName, setRenamingFolderName] = useState('');

  const foldersByParent = useMemo(() => groupFoldersByParent(folders), [folders]);

  useEffect(() => {
    if (!slug) return;
    // Fetch folders
    api.get<FolderNode[]>(`/folders/${slug}`).then(data => {
      if (data) setFolders(data);
    }).catch(err => console.warn('Falha ao carregar pastas:', err.message));
  }, [slug]);

  const openFolderModal = (parentId: string | null, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setNewFolderParentId(parentId);
    setShowFolderModal(true);
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim() || creatingFolder) return;

    setCreatingFolder(true);
    try {
      const parentId = newFolderParentId;
      const data = await api.post<FolderNode>(`/folders/${slug}`, { name: newFolderName, parentId });
      if (data) {
        setFolders(prev => [data, ...prev]);
        // Abre o pai: é ali que a subpasta nova aparece, na fileira de baixo.
        if (parentId) setActiveFolder(parentId);
        setNewFolderName('');
        setNewFolderParentId(null);
        setShowFolderModal(false);
      }
    } catch (err) {
      console.error('Failed to create folder:', err);
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleMoveFolder = async (folderId: string, parentId: string | null) => {
    const previous = folders;
    setFolders(prev => prev.map(f => (f.id === folderId ? { ...f, parentId } : f)));
    try {
      await api.patch<FolderNode>(`/folders/${folderId}`, { parentId });
    } catch (err) {
      console.error('Failed to move folder:', err);
      setFolders(previous); // o servidor recusou (ciclo, outra marca): desfaz o otimismo
    }
  };

  const handleMoveToFolder = async (postId: string, folderId: string | null) => {
    try {
      await api.put(`/posts/${postId}`, { folderId });
      // Optimistic update
      if (mutate) mutate();
    } catch (err) {
      console.error('Failed to move post:', err);
    }
  };

  const handleDeletePost = async (postId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const confirmed = await confirmAction('Deseja excluir esta arte permanentemente?', {
      title: 'Excluir arte',
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.delete(`/posts/${postId}`);
      if (mutate) mutate();
      if (activePreviewPost?.id === postId) setActivePreviewPost(null);
    } catch (err) {
      console.error('Failed to delete post:', err);
      showToast('Não foi possível excluir a arte.', 'error');
    }
  };

  const handleDragStart = (postId: string) => {
    setDraggedPostId(postId);
  };

  const handleFolderDragStart = (folderId: string, e: React.DragEvent) => {
    e.stopPropagation();
    setDraggedFolderId(folderId);
  };

  const handleDragOver = (e: React.DragEvent, targetFolderId: string | null) => {
    // Arrastando uma PASTA: o alvo vira o novo pai ('root' = tirar do aninhamento).
    if (draggedFolderId) {
      const dragged = folders.find(f => f.id === draggedFolderId);
      if (!dragged) return;

      if (targetFolderId === 'unassigned') return; // "Sem pasta" só vale para posts

      if (targetFolderId === 'root') {
        if (!dragged.parentId) return; // já está na raiz
      } else if (targetFolderId) {
        // Soltar uma pasta dentro dela mesma ou de uma descendente destrói a árvore:
        // o ramo perde a raiz e some da tela. O backend também recusa.
        if (collectFolderSubtree(dragged.id, foldersByParent).has(targetFolderId)) return;
        if (dragged.parentId === targetFolderId) return; // já é o pai
      }

      e.preventDefault();
      setDragOverFolderId(targetFolderId);
      return;
    }

    if (!draggedPostId) return;

    const post = posts.find(p => p.id === draggedPostId);
    if (!post) return;

    // Todas as Artes (root) não deve aceitar drop de post, pois é apenas um filtro de visualização
    if (targetFolderId === 'root') return;

    // Não permitir drop em "Sem pasta" se o post já estiver sem pasta
    if (targetFolderId === 'unassigned' && !post.folderId) return;

    // Não permitir drop na mesma pasta que o post já está
    if (targetFolderId === post.folderId) return;

    e.preventDefault(); // Permite o drop apenas se as condições acima forem atendidas
    setDragOverFolderId(targetFolderId);
  };

  const handleDrop = async (e: React.DragEvent, folderId: string | null) => {
    e.preventDefault();
    if (draggedFolderId) {
      await handleMoveFolder(draggedFolderId, folderId === 'root' ? null : folderId);
    } else if (draggedPostId) {
      await handleMoveToFolder(draggedPostId, folderId === 'unassigned' ? null : folderId);
    }
    setDraggedPostId(null);
    setDraggedFolderId(null);
    setDragOverFolderId(null);
  };

  const handleDeleteFolder = async (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();

    const removed = collectFolderSubtree(folderId, foldersByParent);
    const subfolderCount = removed.size - 1;
    const message = subfolderCount > 0
      ? `Deseja excluir esta pasta e suas ${subfolderCount} subpasta(s)? As artes não serão deletadas, apenas movidas para a galeria geral.`
      : 'Deseja excluir esta pasta? Os itens não serão deletados, apenas movidos para a galeria geral.';
    const confirmed = await confirmAction(message, {
      title: 'Excluir pasta',
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!confirmed) return;

    try {
      await api.delete(`/folders/${folderId}`);
      // O banco apaga a subárvore em cascata; a tela precisa refletir o mesmo.
      setFolders(prev => prev.filter(f => !removed.has(f.id)));
      if (activeFolder && removed.has(activeFolder)) {
        setActiveFolder(folders.find(f => f.id === folderId)?.parentId ?? null);
      }
      if (mutate) mutate(); // os posts das pastas removidas voltaram para "Sem pasta"
    } catch (err) {
      console.error('Failed to delete folder:', err);
    }
  };

  const filteredPosts = posts.filter(post => {
    const matchesFolder = activeFolder === null ? true :
      activeFolder === 'unassigned' ? !post.folderId :
      post.folderId === activeFolder;

    const matchesBundle =
      activeBundle === 'PRESENTATION' ? post.type === 'PRESENTATION' :
      (post.type === 'CAROUSEL' || post.type === 'SINGLE_IMAGE');

    const dimensions = extractDimensions(post.content);
    const ratioTag = getAspectRatioTag(dimensions.width, dimensions.height);
    const matchesFormat = activeFormat === 'all' || ratioTag === activeFormat || ratioTag === 'unknown';

    const q = query.trim().toLowerCase();
    const matchesQuery = !q || (post.name ?? '').toLowerCase().includes(q);

    return matchesFolder && matchesBundle && matchesFormat && matchesQuery;
  });

  const presentationCount = posts.filter(p => p.type === 'PRESENTATION').length;
  const designCount = posts.length - presentationCount;
  const pastaAtual = activeFolder && activeFolder !== 'unassigned' ? folders.find(f => f.id === activeFolder) ?? null : null;
  const caminho = pastaAtual ? caminhoDaPasta(pastaAtual.id, folders) : [];
  const pastasAqui = foldersByParent.get(pastaAtual?.id ?? null) ?? [];
  const renomeandoAtual = !!pastaAtual && renamingFolderId === pastaAtual.id;
  // "Materiais" no caminho da pasta aberta também é alvo: arte solta ali sai da pasta;
  // pasta solta ali vai para a raiz.
  const alvoDaRaiz = draggedFolderId ? 'root' : 'unassigned';

  const handleDownload = (e: React.MouseEvent, url: string, filename: string) => {
    e.preventDefault();
    e.stopPropagation();
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export do deck como arquivo. Antes isto era um laço no navegador: uma requisição
  // por slide (cada uma segurando um render de chromium) e — pior — CAPADO EM 12.
  // Um deck de 30 baixava 12 imagens soltas e não avisava ninguém. Agora é um job na
  // fila que devolve UM arquivo com o deck inteiro.
  const handleDownloadDeck = async (
    e: React.MouseEvent,
    postId: string,
    formato: DeckFileFormat,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    if (exportando) return;

    setExportando({ postId, formato, done: 0, total: 0 });
    try {
      await exportarDeck(postId, formato, (done, total) =>
        setExportando({ postId, formato, done, total }),
      );
    } catch (err) {
      console.error('[export deck]', err);
      showToast(getApiErrorMessage(err, 'Não consegui gerar o arquivo do deck.'), 'error');
    } finally {
      setExportando(null);
    }
  };

  const handleExportCanva = async (e: React.MouseEvent, postId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (exportandoCanva) return;

    setExportandoCanva({ postId, done: 0, total: 0 });
    try {
      await exportPostToCanva(postId, {
        onProgress: (done, total) => setExportandoCanva({ postId, done, total }),
      });
      showToast('Exportado para o Canva com sucesso!', 'success');
    } catch (err) {
      console.error('[export canva]', err);
      showToast(getApiErrorMessage(err, 'Não consegui exportar para o Canva.'), 'error');
    } finally {
      setExportandoCanva(null);
    }
  };

  const handleRenameFolder = async (e: React.FormEvent, folderId: string) => {
    e.preventDefault();
    if (!renamingFolderName.trim()) return;
    try {
      const updated = await api.patch<FolderNode>(`/folders/${folderId}`, { name: renamingFolderName.trim() });
      setFolders((prev) => prev.map((f) => (f.id === folderId ? updated : f)));
      setRenamingFolderId(null);
      setRenamingFolderName('');
    } catch (err) {
      console.error('Failed to rename folder:', err);
      showToast(getApiErrorMessage(err, 'Não consegui renomear a pasta.'), 'error');
    }
  };

  const formatStatus = (status?: string) => {
    switch (status) {
      case 'READY': return 'Pronto';
      case 'GENERATING': return 'Gerando';
      case 'FAILED': return 'Falhou';
      case 'DRAFT': return 'Rascunho';
      default: return status || 'Pronto';
    }
  };

  return (
    <div>
      {showFolderModal && (
        <FolderModal
          onClose={() => setShowFolderModal(false)}
          newFolderParentId={newFolderParentId}
          folders={folders}
          newFolderName={newFolderName}
          setNewFolderName={setNewFolderName}
          creatingFolder={creatingFolder}
          handleCreateFolder={handleCreateFolder}
        />
      )}

      {activePreviewPost && (
        <PreviewModal
          post={activePreviewPost}
          onClose={() => setActivePreviewPost(null)}
          slug={slug}
          canEdit={canEdit}
          folders={folders}
          onMoveToFolder={handleMoveToFolder}
          onDeletePost={handleDeletePost}
          onDownload={handleDownload}
          onDownloadDeck={handleDownloadDeck}
          exportando={exportando}
          onCanvaExport={(post) => {
            setActiveCanvaExportPost(post);
            setCanvaFormat('png');
          }}
          onPublishPresentation={publishPostWithMutate}
          onUnpublishPresentation={unpublishPostWithMutate}
          publishingHost={publishingHost}
          hostErro={hostErro}
        />
      )}

      {activeCanvaExportPost && (
        <CanvaExportModal
          post={activeCanvaExportPost}
          onClose={() => setActiveCanvaExportPost(null)}
          canvaFormat={canvaFormat}
          setCanvaFormat={setCanvaFormat}
          exportando={exportando}
          exportandoCanva={exportandoCanva}
          onExecutarCanvaExport={handleExecutarCanvaExportWrapper}
        />
      )}

      {chatHistoryPreview && (
        <ChatHistoryModal
          chatHistoryPreview={chatHistoryPreview}
          onClose={() => setChatHistoryPreview(null)}
          slug={slug}
        />
      )}

      <PageHeader
        title="Materiais"
        description={`Artes e apresentações geradas para ${brand?.name ?? marca}.`}
        actions={(
          <Link href={newPieceHref(slug)}>
            <Button size="sm">
              <Sparkles size={14} />
              Novo material
            </Button>
          </Link>
        )}
      />

      <div className={styles.controls}>
        <div className={styles.bundleTabs} role="tablist" aria-label="Tipo de material">
          <button
            type="button"
            role="tab"
            aria-selected={activeBundle === 'PRESENTATION'}
            className={`${styles.bundleTab} ${activeBundle === 'PRESENTATION' ? styles.bundleTabActive : ''}`}
            onClick={() => setActiveBundle('PRESENTATION')}
          >
            <Presentation size={16} />
            Apresentações
            <span className={styles.tabCount}>{presentationCount}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeBundle === 'DESIGNS'}
            className={`${styles.bundleTab} ${activeBundle === 'DESIGNS' ? styles.bundleTabActive : ''}`}
            onClick={() => setActiveBundle('DESIGNS')}
          >
            <LayoutGrid size={16} />
            Instagram
            <span className={styles.tabCount}>{designCount}</span>
          </button>
        </div>

        <div className={styles.controlsEnd}>
          {/* Formato era uma segunda fileira de chips só na aba Instagram; virou um seletor na mesma linha. */}
          {activeBundle === 'DESIGNS' && (
            <label className={styles.formatSelect}>
              <select
                value={activeFormat}
                onChange={(e) => setActiveFormat(e.target.value as typeof activeFormat)}
                aria-label="Filtrar por formato"
              >
                <option value="all">Todos os formatos</option>
                <option value="1:1">1:1 · Quadrado</option>
                <option value="3:4">3:4 · Retrato</option>
                <option value="4:5">4:5 · Feed</option>
                <option value="16:9">16:9 · Paisagem</option>
                <option value="9:16">9:16 · Story</option>
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>
          )}
          <label className={styles.search}>
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar pelo nome"
              aria-label="Buscar artes pelo nome"
            />
          </label>
          <div className={styles.viewToggle} role="group" aria-label="Modo de visualização">
            <button
              type="button"
              className={`${styles.toggleBtn} ${viewMode === 'list' ? styles.toggleBtnActive : ''}`}
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              title="Visualização em lista"
            >
              <List size={18} />
            </button>
            <button
              type="button"
              className={`${styles.toggleBtn} ${viewMode === 'grid' ? styles.toggleBtnActive : ''}`}
              onClick={() => setViewMode('grid')}
              aria-pressed={viewMode === 'grid'}
              title="Visualização em grade"
            >
              <LayoutGrid size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Pasta aberta: caminho clicável (e alvo de arrasto) e as ações à vista, sem menu escondido. */}
      {pastaAtual && (
        <div className={styles.folderHead}>
          <nav className={styles.crumbs} aria-label="Caminho da pasta">
            <button
              type="button"
              className={`${styles.crumb} ${dragOverFolderId === alvoDaRaiz ? styles.crumbDragOver : ''}`}
              onClick={() => setActiveFolder(null)}
              onDragOver={(e) => handleDragOver(e, alvoDaRaiz)}
              onDragLeave={() => setDragOverFolderId(null)}
              onDrop={(e) => handleDrop(e, alvoDaRaiz)}
              title="Solte uma arte aqui para tirá-la da pasta"
            >
              Materiais
            </button>
            {caminho.slice(0, -1).map((f) => (
              <Fragment key={f.id}>
                <ChevronRight size={14} aria-hidden="true" />
                <button
                  type="button"
                  className={`${styles.crumb} ${dragOverFolderId === f.id ? styles.crumbDragOver : ''}`}
                  onClick={() => setActiveFolder(f.id)}
                  onDragOver={(e) => handleDragOver(e, f.id)}
                  onDragLeave={() => setDragOverFolderId(null)}
                  onDrop={(e) => handleDrop(e, f.id)}
                >
                  {f.name}
                </button>
              </Fragment>
            ))}
          </nav>

          <div className={styles.folderHeadRow}>
            {renomeandoAtual ? (
              <form onSubmit={(e) => handleRenameFolder(e, pastaAtual.id)} className={styles.folderHeadForm}>
                <FolderOpen size={24} aria-hidden="true" />
                <input
                  type="text"
                  value={renamingFolderName}
                  onChange={(e) => setRenamingFolderName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') setRenamingFolderId(null); }}
                  autoFocus
                  aria-label="Novo nome da pasta"
                  className={styles.folderHeadInput}
                  onBlur={() => setRenamingFolderId(null)}
                />
              </form>
            ) : (
              <h2 className={styles.folderHeadTitle}>
                <FolderOpen size={24} aria-hidden="true" />
                {pastaAtual.name}
              </h2>
            )}
            {canEdit && !renomeandoAtual && (
              <div className={styles.folderHeadActions}>
                <button
                  type="button"
                  className={styles.ghostBtn}
                  onClick={() => { setRenamingFolderId(pastaAtual.id); setRenamingFolderName(pastaAtual.name); }}
                >
                  <Edit3 size={14} aria-hidden="true" /> Renomear
                </button>
                <button type="button" className={styles.ghostBtn} onClick={(e) => openFolderModal(pastaAtual.id, e)}>
                  <FolderPlus size={14} aria-hidden="true" /> Nova subpasta
                </button>
                <button
                  type="button"
                  className={`${styles.ghostBtn} ${styles.ghostDanger}`}
                  onClick={(e) => void handleDeleteFolder(pastaAtual.id, e)}
                >
                  <Trash2 size={14} aria-hidden="true" /> Excluir
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pastas (ou subpastas da aberta) como quadros com as capas do que está dentro. */}
      {(pastasAqui.length > 0 || !pastaAtual) && (
        <section className={styles.foldersSection} aria-label={pastaAtual ? 'Subpastas' : 'Pastas'}>
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>
              {pastaAtual ? 'Subpastas' : 'Pastas'}
              {pastasAqui.length > 0 && <span className={styles.sectionCount}>{pastasAqui.length}</span>}
            </h2>
            {!pastaAtual && (
              <button
                type="button"
                className={styles.ghostBtn}
                onClick={() => openFolderModal(null)}
                disabled={!canEdit}
                title={canEdit ? undefined : hint}
              >
                <FolderPlus size={14} aria-hidden="true" /> Nova pasta
              </button>
            )}
          </div>
          {pastasAqui.length === 0 ? (
            <p className={styles.sectionHint}>Crie uma pasta e arraste as artes para ela.</p>
          ) : (
            <div className={styles.folderGrid}>
              {pastasAqui.map((folder) => {
                // A pasta é a mesma nas duas abas: o quadro mostra tudo o que ela guarda,
                // senão uma pasta só de apresentações aparecia "Vazia" na aba Instagram.
                const artes = artesDaPasta(folder.id, foldersByParent, posts);
                const subpastas = foldersByParent.get(folder.id)?.length ?? 0;
                return (
                  <FolderTile
                    key={folder.id}
                    name={folder.name}
                    capas={artes}
                    resumo={resumoDaPasta(artes.length, subpastas)}
                    dragOver={dragOverFolderId === folder.id}
                    draggable={canEdit}
                    onOpen={() => setActiveFolder(folder.id)}
                    onDragStart={(e) => handleFolderDragStart(folder.id, e)}
                    onDragEnd={() => { setDraggedFolderId(null); setDragOverFolderId(null); }}
                    onDragOver={(e) => handleDragOver(e, folder.id)}
                    onDragLeave={() => setDragOverFolderId(null)}
                    onDrop={(e) => handleDrop(e, folder.id)}
                  />
                );
              })}
            </div>
          )}
        </section>
      )}

      {(pastasAqui.length > 0 || !pastaAtual) && (
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>
            {pastaAtual ? 'Nesta pasta' : 'Todas as artes'}
            <span className={styles.sectionCount}>{filteredPosts.length}</span>
          </h2>
        </div>
      )}

      {loading ? (
        <div className={styles.loadingState} role="status" aria-live="polite">Carregando galeria…</div>
      ) : error ? (
        <p className={styles.error}>Erro ao carregar: {error}</p>
      ) : posts.length === 0 ? (
        <div className={styles.empty}>Nenhum material ainda. Abra a tela Criar para fazer o primeiro.</div>
      ) : filteredPosts.length === 0 ? (
        activeBundle === 'DESIGNS' && designCount === 0 && !query.trim() ? (
          <div className={styles.emptyCreate}>
            <span>Nenhuma peça de Instagram neste projeto ainda. Comece por um formato:</span>
            <span className={styles.emptyCreateLinks}>
              {INSTAGRAM_CREATE_LINKS.map((item) => (
                <Link key={item.preset} href={createHref(slug, item.preset)} className={styles.emptyCreateLink}>
                  {item.label} <span className={styles.emptyCreateBadge}>{item.badge}</span>
                </Link>
              ))}
            </span>
          </div>
        ) : (
          <div className={styles.empty}>
            {query.trim() ? `Nenhuma arte com “${query.trim()}” no nome.` : 'Nenhuma arte encontrada nesta pasta.'}
          </div>
        )
      ) : viewMode === 'grid' ? (
        <div className={`${styles.grid} ${activeBundle === 'PRESENTATION' ? styles.gridPresentations : styles.gridDesigns}`}>
          {filteredPosts.map((post, index) => {
            const preview = extractPreviewSource(post.content, null);
            const imageUrl = post.previewUrl || (preview?.kind === 'image' ? preview.url : null);
            const htmlContent = preview?.kind === 'html-design' ? preview.content : null;

            return (
              <div
                key={post.id}
                className={`${styles.postCard} ${draggedPostId === post.id ? styles.postCardDragging : ''}`}
                draggable
                onDragStart={() => handleDragStart(post.id)}
                onDragEnd={() => setDraggedPostId(null)}
              >
                  <div
                    className={`${styles.postThumb} ${activeBundle === 'PRESENTATION' ? styles.postThumbPresentation : styles.postThumbDesign}`}
                    onClick={() => void openPreview(post)}
                  >
                    {openingPostId === post.id && (
                      <div className={styles.thumbOverlay} role="status">
                        <span className={styles.hoverText}>Abrindo…</span>
                      </div>
                    )}

                    {post.status === 'FAILED' || post.status === 'GENERATING' ? (
                      <div className={styles.thumbEmpty}>
                        <span className={post.status === 'FAILED' ? styles.thumbStatusFailed : styles.thumbStatus}>
                          {post.status === 'FAILED' ? 'Falhou ao gerar' : 'Gerando…'}
                        </span>
                      </div>
                    ) : imageUrl ? (
                      <Image
                        src={imageUrl}
                        alt="Post thumbnail"
                        fill
                        className={styles.thumbImage}
                        sizes="(max-width: 640px) 100vw, 380px"
                        unoptimized={imageUrl.startsWith('data:') || imageUrl.startsWith('blob:')}
                        priority={index < 4}
                      />
                    ) : htmlContent ? (
                      <div className={styles.thumbDesign}>
                        <HtmlSlideRenderer content={htmlContent} mode="cover" hideNav />
                      </div>
                    ) : (
                      <div className={styles.thumbEmpty}>
                        <span className={styles.thumbStatus}>Sem preview</span>
                      </div>
                    )}
                  </div>
                  
                  <div className={styles.postBody}>
                    {renamingPostId === post.id ? (
                      <form onSubmit={(e) => handleRenamePost(e, post.id)} style={{ width: '100%' }} onClick={(e) => e.stopPropagation()}>
                        <input
                          type="text"
                          value={newPostName}
                          onChange={(e) => setNewPostName(e.target.value)}
                          autoFocus
                          aria-label="Novo nome"
                          className={styles.renameInput}
                          onBlur={() => setRenamingPostId(null)}
                        />
                      </form>
                    ) : (
                      <div className={styles.postTitleRow}>
                        <h4 className={`${styles.postTitle} ${post.name ? '' : styles.postTitleMuted}`} title={post.name || undefined}>
                          {post.name || `${formatPostType(post.type, (post.content as { format?: unknown } | null | undefined)?.format)} sem nome`}
                        </h4>
                        {canEdit && (
                          <button
                            type="button"
                            className={styles.renameBtn}
                            onClick={(e) => { e.stopPropagation(); setRenamingPostId(post.id); setNewPostName(post.name || ''); }}
                            title="Renomear"
                            aria-label={`Renomear ${post.name || 'esta arte'}`}
                          >
                            <Edit3 size={14} />
                          </button>
                        )}
                      </div>
                    )}
                    <div className={styles.postMeta}>
                      {htmlContent && post.status !== 'FAILED' && post.status !== 'GENERATING' && (
                        <span>{pluralSlides(post.slideCount ?? htmlContent.slides.length)}</span>
                      )}
                      <span>{formatDay(post.createdAt)}</span>
                      {post.publicSlug && (
                        <span className={styles.postLive} title="Tem link público ativo">
                          <Globe size={12} aria-hidden="true" /> No ar
                        </span>
                      )}
                    </div>
                  </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className={styles.list}>
          {filteredPosts.map((post, index) => {
            const preview = extractPreviewSource(post.content, null);
            const imageUrl = post.previewUrl || (preview?.kind === 'image' ? preview.url : null);
            const htmlContent = preview?.kind === 'html-design' ? preview.content : null;
            const chatHistory = extractChatHistory(post.content);
            const sessionId = extractSessionId(post.content);

            return (
              <div
                key={post.id}
                className={`${styles.listItem} ${draggedPostId === post.id ? styles.postCardDragging : ''}`}
                draggable
                onDragStart={() => handleDragStart(post.id)}
                onDragEnd={() => setDraggedPostId(null)}
              >
                <div className={styles.listInfo}>
                  <div className={styles.listThumb}>
                    {imageUrl ? (
                      <button
                        type="button"
                        className={styles.thumbDesign}
                        style={{ cursor: 'pointer', width: '100%', height: '100%', border: 'none', padding: 0, background: 'transparent' }}
                        onClick={(e) => {
                          e.stopPropagation();
                          void openPreview(post);
                        }}
                        aria-label={`Visualizar ${post.name || 'arte'}`}
                      >
                        <Image
                          src={imageUrl}
                          alt="Post thumbnail"
                          fill
                          className={styles.thumbImage}
                          sizes="64px"
                          unoptimized={imageUrl.startsWith('data:') || imageUrl.startsWith('blob:')}
                          priority={index < 6}
                        />
                      </button>
                    ) : htmlContent ? (
                      <button
                        type="button"
                        className={styles.thumbDesign}
                        style={{ cursor: 'pointer', width: '100%', height: '100%', border: 'none', padding: 0, background: 'transparent' }}
                        onClick={(e) => { e.stopPropagation(); void openPreview(post); }}
                        aria-label={`Visualizar ${post.name || 'arte'}`}
                      >
                        <HtmlSlideRenderer content={htmlContent} mode="cover" hideNav />
                      </button>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '100%', color: 'var(--color-text-tertiary)', backgroundColor: 'var(--color-bg-secondary)' }}>
                        <LayoutGrid size={20} />
                      </div>
                    )}
                  </div>
                  <div className={styles.listDetails}>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      {renamingPostId === post.id ? (
                        <form onSubmit={(e) => handleRenamePost(e, post.id)}>
                          <input 
                            type="text" 
                            value={newPostName} 
                            onChange={(e) => setNewPostName(e.target.value)} 
                            autoFocus 
                            style={{ padding: '4px', fontSize: '14px', borderRadius: '4px', border: '1px solid var(--color-border)' }}
                            onBlur={() => setRenamingPostId(null)}
                          />
                        </form>
                      ) : (
                        <span style={{ fontWeight: 500, color: 'var(--color-text)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          {post.name || `${formatPostType(post.type, (post.content as { format?: unknown } | null | undefined)?.format)} sem nome`}
                          <button onClick={(e) => { e.stopPropagation(); setRenamingPostId(post.id); setNewPostName(post.name || ''); }} style={{ background: 'none', border: 'none', color: 'var(--color-text-secondary)', cursor: 'pointer', padding: 0 }}>
                            <Edit3 size={14} />
                          </button>
                        </span>
                      )}
                      <div className={styles.listMeta}>
                        <span>{formatPostType(post.type, (post.content as { format?: unknown } | null | undefined)?.format)}</span>
                        <span>•</span>
                        <span>{formatDay(post.createdAt)}</span>
                        <span>•</span>
                        <span
                          className={styles.postStatus}
                          data-status={post.status || 'READY'}
                          style={{ position: 'static', background: 'var(--color-bg-secondary)', color: 'var(--color-text-secondary)' }}
                        >
                          {formatStatus(post.status)}
                        </span>
                        {post.createdBy && (
                          <>
                            <span>•</span>
                            <span title={post.createdBy.email}>por {post.createdBy.name.split(' ')[0]}</span>
                          </>
                        )}
                        {htmlContent && (
                          <>
                            <span>•</span>
                            <span>{pluralSlides(post.slideCount ?? htmlContent.slides.length)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className={styles.listActions}>
                  {imageUrl && (
                    <>
                      <button
                        className={styles.actionBtn}
                        onClick={(e) => { e.stopPropagation(); void openPreview(post); }}
                        title="Visualizar"
                      >
                        <Maximize2 size={16} />
                      </button>
                      <button
                        className={styles.actionBtn}
                        onClick={(e) => handleDownload(e, imageUrl, `post-${post.id}.png`)}
                        title="Baixar imagem"
                      >
                        <Download size={16} />
                      </button>
                    </>
                  )}
                  {htmlContent && canEdit && (
                    <Link
                      href={`/${slug}/editor/${post.id}`}
                      className={styles.actionBtn}
                      title="Abrir no Editor"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <PenLine size={16} />
                    </Link>
                  )}
                  {htmlContent && (
                    <button
                      className={styles.actionBtn}
                      onClick={(e) => handleExportCanva(e, post.id)}
                      disabled={exportandoCanva !== null}
                      title="Exportar / Baixar design"
                    >
                      {exportandoCanva?.postId === post.id
                        ? <Loader2 size={16} className={styles.spin} />
                        : <Send size={16} />}
                    </button>
                  )}
                  {htmlContent && !imageUrl && (
                     <button
                      className={styles.actionBtn}
                      onClick={() => void openPreview(post)}
                      title="Visualizar apresentação"
                     >
                       <Maximize2 size={16} />
                     </button>
                  )}
                  {(post.hasChatHistory || chatHistory.length > 0 || sessionId) && (
                    <button
                      className={styles.actionBtn}
                      onClick={() => void openChatHistory(post)}
                      title="Ver histórico da conversa"
                    >
                      <MessageSquareText size={16} />
                    </button>
                  )}
                  {canEdit && (
                    <button
                      className={styles.actionBtn}
                      onClick={(e) => handleDeletePost(post.id, e)}
                      title="Excluir"
                      aria-label={`Excluir ${post.name || 'esta arte'}`}
                      style={{ color: 'rgb(220, 38, 38)' }}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
