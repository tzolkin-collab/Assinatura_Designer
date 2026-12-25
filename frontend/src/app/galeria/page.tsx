'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Search, Plus, Filter, Loader2, X, Trash2, Edit3, Lock, Check, TriangleAlert } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import { useAuth } from '@/hooks';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Card from '@/components/ui/Card';
import ConfirmDeleteBrandModal from '@/components/shared/ConfirmDeleteBrandModal';
import Modal from '@/components/ui/Modal';
import { showToast } from '@/components/ui/AppFeedbackProvider';
import styles from './galeria.module.css';
import { api } from '@/lib/api/client';
import NewCollabModal from '@/components/collab/NewCollabModal';

interface Brand {
  id: string;
  /** BASE = projeto-base; INTERNAL / PARTNERSHIP = desdobramento ligado a um projeto-base. */
  kind?: 'BASE' | 'INTERNAL' | 'PARTNERSHIP';
  parentBrandId?: string | null;
  collab?: { baseProtagonism?: number; partner?: { name: string } } | null;
  slug: string;
  name: string;
  color?: string;
  logoUrl?: string;
  updatedAt: string;
  _count?: { posts: number };
  user?: {
    id: string;
    name: string;
    email: string;
  };
  myRole?: string;
  pendingRequest?: boolean;
}

export default function GaleriaPage() {
  const { user: authUser } = useAuth();
  const isAdmin = authUser?.role === 'ADMIN';
  const router = useRouter();
  const searchParams = useSearchParams();
  const [search, setSearch] = useState('');

  // Aviso de "caiu aqui porque a marca não existe/você não tem acesso" —
  // useBrandPermissions redireciona pra cá com ?erro=marca-invalida em vez de
  // deixar a página da marca presa numa tela quebrada. Lido uma vez na inicialização
  // e a URL é limpa em seguida.
  const [erroMarcaInvalida, setErroMarcaInvalida] = useState(
    () => searchParams?.get('erro') === 'marca-invalida',
  );
  useEffect(() => {
    if (erroMarcaInvalida) {
      router.replace('/galeria');
    }
  }, [erroMarcaInvalida, router]);
  
  // Filtros
  // ?modo=descobrir abre direto em "Outros projetos": é para onde o antigo /projetos redireciona.
  // Só o administrador tem esse filtro; para os demais vale sempre "Meus projetos".
  const [requestedMode, setFilterMode] = useState<'my' | 'discover'>(
    () => (searchParams?.get('modo') === 'descobrir' ? 'discover' : 'my'),
  );
  const filterMode = isAdmin ? requestedMode : 'my';
  const [brandsState, setBrandsState] = useState<{ mode: 'my' | 'discover' | null; items: Brand[] }>({
    mode: null,
    items: [],
  });
  const [reloadTick, setReloadTick] = useState(0);
  const [showFilterDropdown, setShowFilterDropdown] = useState(false);
  const [requestingAccessSlug, setRequestingAccessSlug] = useState<string | null>(null);

  // Apagar marca
  const [deleteTarget, setDeleteTarget] = useState<Brand | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Editar marca
  const [editTarget, setEditTarget] = useState<Brand | null>(null);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('#171717');
  const [savingEdit, setSavingEdit] = useState(false);

  // Novo desdobramento a partir de um projeto-base (o formulário é o NewCollabModal)
  const [collabParent, setCollabParent] = useState<Brand | null>(null);

  useEffect(() => {
    let cancelled = false;
    const endpoint = filterMode === 'my' ? '/brands' : '/brands/discover';
    api
      .get<Brand[]>(endpoint)
      .then((data) => {
        if (!cancelled) {
          setBrandsState({ mode: filterMode, items: data ?? [] });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBrandsState({ mode: filterMode, items: [] });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [filterMode, reloadTick]);

  const loading = brandsState.mode !== filterMode;
  const brands = brandsState.items;
  const setBrands: React.Dispatch<React.SetStateAction<Brand[]>> = (updater) => {
    setBrandsState((prev) => ({
      ...prev,
      items: typeof updater === 'function' ? updater(prev.items) : updater,
    }));
  };
  const loadBrands = () => setReloadTick((n) => n + 1);

  const filtered = brands.filter((b) =>
    b.name.toLowerCase().includes(search.toLowerCase())
  );

  // Agrupa as marcas pelo proprietário (owner)
  // Desdobramentos aparecem dentro do projeto-base, nao como cards soltos. Se a base nao esta
  // na lista (busca ou falta de acesso), o desdobramento sobe para o topo e nao some.
  const collabsOf: { [parentId: string]: Brand[] } = {};
  filtered.forEach((b) => {
    if (b.parentBrandId) (collabsOf[b.parentBrandId] ??= []).push(b);
  });
  const topLevel = filtered.filter(
    (b) => !b.parentBrandId || !filtered.some((p) => p.id === b.parentBrandId),
  );

  const groups: { [ownerName: string]: Brand[] } = {};
  topLevel.forEach((brand) => {
    const ownerName = brand.user?.name || 'Sem responsável';
    if (!groups[ownerName]) {
      groups[ownerName] = [];
    }
    groups[ownerName].push(brand);
  });

  const handleDeleteBrand = async () => {
    if (!deleteTarget || deleteConfirm !== deleteTarget.name) return;
    setDeleting(true);
    try {
      await api.delete(`/brands/${deleteTarget.slug}`);
      setBrands((prev) => prev.filter((b) => b.slug !== deleteTarget.slug));
      setDeleteTarget(null);
      setDeleteConfirm('');
    } catch {
      // manter modal aberto em caso de erro
    } finally {
      setDeleting(false);
    }
  };

  const handleEditBrand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || !editName.trim()) return;
    setSavingEdit(true);
    try {
      const updated = await api.put<Brand>(`/brands/${editTarget.slug}`, { name: editName.trim(), color: editColor });
      setBrands((prev) => prev.map((b) => (b.slug === editTarget.slug ? { ...b, ...updated } : b)));
      setEditTarget(null);
    } catch {
      // manter modal aberto em caso de erro
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRequestAccess = async (brandSlug: string) => {
    setRequestingAccessSlug(brandSlug);
    try {
      await api.post(`/brands/${brandSlug}/request-access`, {});
      showToast('Solicitação de acesso enviada com sucesso!', 'success');
      loadBrands();
    } catch (err) {
      console.error(err);
      showToast('Não foi possível enviar a solicitação.', 'error');
    } finally {
      setRequestingAccessSlug(null);
    }
  };

  const openCollabModal = (brand: Brand) => setCollabParent(brand);

  const openEditModal = (brand: Brand) => {
    setEditTarget(brand);
    setEditName(brand.name);
    setEditColor(brand.color || '#171717');
  };

  const closeEditModal = () => {
    if (savingEdit) return;
    setEditTarget(null);
  };

  const closeDeleteModal = () => {
    if (deleting) return;
    setDeleteTarget(null);
    setDeleteConfirm('');
  };

  return (
    <div>
      <PageHeader
        title="Projetos"
        description="Cada projeto tem a sua identidade; os desdobramentos herdam a do projeto-base."
        actions={
          <Link href="/onboarding">
            <Button size="sm">
              <Plus size={16} />
              Novo projeto
            </Button>
          </Link>
        }
      />

      {erroMarcaInvalida && (
        <div
          role="alert"
          style={{
            display: 'flex', alignItems: 'center', gap: 10, margin: '0 0 16px',
            padding: '10px 14px', borderRadius: 10, fontSize: 13.5,
            background: '#fef3c7', border: '1px solid #fde68a', color: '#92400e',
          }}
        >
          <TriangleAlert size={16} style={{ flexShrink: 0 }} />
          <span>Essa marca não existe ou você não tem acesso a ela. Escolha uma marca abaixo.</span>
          <button
            type="button"
            onClick={() => setErroMarcaInvalida(false)}
            aria-label="Fechar aviso"
            style={{ marginLeft: 'auto', border: 'none', background: 'transparent', cursor: 'pointer', color: 'inherit', display: 'flex' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className={styles.toolbar}>
        <div className={styles.searchWrapper}>
          <Input
            placeholder="Buscar projeto"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            icon={<Search size={16} />}
          />
        </div>
        {/* Projeto é privado por padrão: só o administrador do sistema vê os que não são dele. */}
        {isAdmin && (
          <div style={{ position: 'relative' }}>
            <Button variant="secondary" size="sm" onClick={() => setShowFilterDropdown(!showFilterDropdown)}>
              <Filter size={14} />
              <span>{filterMode === 'my' ? 'Meus projetos' : 'Outros projetos'}</span>
            </Button>
            {showFilterDropdown && (
              <div className={styles.dropdownList} style={{ position: 'absolute', right: 0, top: '42px', zIndex: 'var(--z-dropdown)', minWidth: '200px', boxShadow: 'var(--shadow-lg)' }} onMouseDown={(e) => e.preventDefault()}>
                <div 
                  className={styles.dropdownItem} 
                  onClick={() => { setFilterMode('my'); setShowFilterDropdown(false); }}
                  style={{ fontWeight: filterMode === 'my' ? 600 : 400 }}
                >
                  Meus projetos
                </div>
                <div 
                  className={styles.dropdownItem} 
                  onClick={() => { setFilterMode('discover'); setShowFilterDropdown(false); }}
                  style={{ fontWeight: filterMode === 'discover' ? 600 : 400 }}
                >
                  Outros projetos (pedir acesso)
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className={styles.loadingState}>
          <Loader2 className={styles.spinner} />
          <p>Carregando projetos…</p>
        </div>
      ) : (
        <>
          {Object.entries(groups).map(([ownerName, ownerBrands]) => (
            <div key={ownerName} style={{ marginBottom: '32px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--color-border, rgba(0,0,0,0.1))', paddingBottom: '8px', marginBottom: '16px' }}>
                <h3 style={{ fontSize: '15px', fontWeight: 600, color: 'var(--color-text-secondary, #666)' }}>
                  Responsável: <span style={{ color: 'var(--color-text, #111)' }}>{ownerName}</span>
                </h3>
                <span style={{ fontSize: '12px', background: 'var(--color-surface, #f5f5f5)', padding: '2px 8px', borderRadius: '12px', fontWeight: 500 }}>
                  {ownerBrands.length} {ownerBrands.length === 1 ? 'projeto' : 'projetos'}
                </span>
              </div>
              
              <div className={styles.grid}>
                {ownerBrands.map((brand) => (
                  <div key={brand.slug} className={styles.cardWrapper}>
                    {filterMode === 'my' ? (
                      <Link href={`/${brand.slug}`} className={styles.cardLink}>
                        <Card hover padding="none">
                          <div className={styles.cardBanner} style={{ backgroundColor: brand.color || '#171717', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', position: 'relative' }}>
                            {brand.logoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={brand.logoUrl} alt={brand.name} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '16px' }} />
                            ) : (
                              <span className={styles.cardInitial}>{brand.name[0]}</span>
                            )}
                          </div>
                          <div className={styles.cardBody}>
                            <h3 className={styles.cardTitle}>{brand.name}</h3>
                            <div className={styles.cardMeta}>
                              <span>{brand._count?.posts || 0} {(brand._count?.posts || 0) === 1 ? 'post' : 'posts'}</span>
                              <span className={styles.dot}>·</span>
                              <span>{new Date(brand.updatedAt).toLocaleDateString('pt-BR')}</span>
                            </div>
                          </div>
                        </Card>
                      </Link>
                    ) : (
                      <div className={styles.cardLink} style={{ cursor: 'default' }}>
                        <Card padding="none">
                          <div className={styles.cardBanner} style={{ backgroundColor: brand.color || '#171717', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', position: 'relative', opacity: 0.85 }}>
                            {brand.logoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={brand.logoUrl} alt={brand.name} style={{ width: '100%', height: '100%', objectFit: 'contain', padding: '16px' }} />
                            ) : (
                              <span className={styles.cardInitial}>{brand.name[0]}</span>
                            )}
                            <div style={{ position: 'absolute', right: '12px', top: '12px', backgroundColor: 'rgba(0,0,0,0.6)', padding: '6px', borderRadius: '50%', color: '#fff' }}>
                              <Lock size={14} />
                            </div>
                          </div>
                          <div className={styles.cardBody}>
                            <h3 className={styles.cardTitle}>{brand.name}</h3>
                            <div style={{ marginTop: '12px' }}>
                              {brand.pendingRequest ? (
                                <button disabled style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', width: '100%', padding: '8px', fontSize: '13px', color: 'var(--color-text-secondary)', border: '1px solid var(--color-border)', borderRadius: 'var(--radius-md)', backgroundColor: '#f5f5f4', fontWeight: 600 }}>
                                  <Check size={14} /> Solicitação Enviada
                                </button>
                              ) : (
                                <button 
                                  onClick={() => handleRequestAccess(brand.slug)}
                                  disabled={requestingAccessSlug === brand.slug}
                                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', width: '100%', padding: '8px', fontSize: '13px', color: '#fff', border: 'none', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-accent)', cursor: 'pointer', fontWeight: 600 }}
                                >
                                  {requestingAccessSlug === brand.slug ? 'Enviando...' : 'Pedir acesso'}
                                </button>
                              )}
                            </div>
                          </div>
                        </Card>
                      </div>
                    )}

                    {filterMode === 'my' && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', padding: '8px 4px 0' }}>
                        {(collabsOf[brand.id] ?? []).map((c) => (
                          <Link
                            key={c.slug}
                            href={`/${c.slug}/galeria`}
                            title={c.kind === 'PARTNERSHIP' ? `Parceria${c.collab?.partner?.name ? ` com ${c.collab.partner.name}` : ''}` : 'Desdobramento interno'}
                            style={{ fontSize: '12px', padding: '3px 9px', borderRadius: '12px', border: '1px solid var(--color-border, rgba(0,0,0,0.12))', color: 'var(--color-text, #111)', textDecoration: 'none', background: 'var(--color-surface, #f5f5f5)' }}
                          >
                            {c.name}
                          </Link>
                        ))}
                        {!brand.parentBrandId && (brand.myRole === 'OWNER' || brand.myRole === 'ADMIN' || brand.myRole === 'EDITOR') && (
                          <button
                            type="button"
                            onClick={() => openCollabModal(brand)}
                            style={{ fontSize: '12px', padding: '3px 9px', borderRadius: '12px', border: '1px dashed var(--color-border, rgba(0,0,0,0.25))', background: 'transparent', cursor: 'pointer', color: 'var(--color-text-secondary, #666)' }}
                          >
                            + Desdobramento
                          </button>
                        )}
                      </div>
                    )}

                    {filterMode === 'my' && (brand.myRole === 'OWNER' || brand.myRole === 'ADMIN') && (
                      <button
                        className={styles.cardEditBtn}
                        onClick={(e) => { e.preventDefault(); openEditModal(brand); }}
                        title="Editar marca"
                      >
                        <Edit3 size={13} />
                      </button>
                    )}
                    {filterMode === 'my' && brand.myRole === 'OWNER' && (
                      <button
                        className={styles.cardDeleteBtn}
                        onClick={(e) => { e.preventDefault(); setDeleteTarget(brand); }}
                        title="Apagar marca"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}

          {filtered.length === 0 && (
            <div className={styles.empty}>
              <p>
                {search 
                  ? `Nenhum projeto encontrado para "${search}"` 
                  : filterMode === 'my' 
                    ? 'Você ainda não participa de nenhum projeto. Crie um, ou peça um convite a quem cuida do projeto.'
                    : 'Você já participa de todos os projetos.'
                }
              </p>
            </div>
          )}
        </>
      )}

      {/* Novo desdobramento */}
      {collabParent && (
        <NewCollabModal
          parent={collabParent}
          onClose={() => setCollabParent(null)}
          onCreated={() => {
            setCollabParent(null);
            loadBrands();
          }}
        />
      )}

      {/* Apagar Marca Modal */}
      {deleteTarget && (
        <ConfirmDeleteBrandModal
          brandName={deleteTarget.name}
          confirmText={deleteConfirm}
          onConfirmTextChange={setDeleteConfirm}
          deleting={deleting}
          onClose={closeDeleteModal}
          onConfirm={() => void handleDeleteBrand()}
        />
      )}

      {/* Editar projeto Modal */}
      {editTarget && (
        <Modal
          onClose={closeEditModal}
          disableClose={savingEdit}
          ariaLabelledBy="edit-brand-modal-title"
          overlayClassName={styles.modalOverlay}
          contentClassName={styles.modal}
        >
            <div className={styles.modalHeader}>
              <h2 id="edit-brand-modal-title" className={styles.modalTitle}>Editar projeto</h2>
              <button type="button" className={styles.modalClose} onClick={closeEditModal} aria-label="Fechar">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleEditBrand} className={styles.modalForm}>
              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Nome do projeto</label>
                <input
                  className={styles.formInput}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="Ex: Minha Marca"
                  required
                  autoFocus
                />
              </div>

              <div className={styles.formGroup}>
                <label className={styles.formLabel}>Cor de destaque</label>
                <div className={styles.colorPickerRow}>
                  <input
                    type="color"
                    value={editColor}
                    onChange={(e) => setEditColor(e.target.value)}
                    className={styles.colorPicker}
                  />
                  <span className={styles.colorValue}>{editColor}</span>
                </div>
              </div>

              <div className={styles.modalActions}>
                <Button type="button" variant="secondary" size="sm" onClick={closeEditModal} disabled={savingEdit}>
                  Cancelar
                </Button>
                <Button type="submit" size="sm" disabled={savingEdit || !editName.trim()}>
                  {savingEdit ? 'Salvando...' : 'Salvar alterações'}
                </Button>
              </div>
            </form>
        </Modal>
      )}
    </div>
  );
}
