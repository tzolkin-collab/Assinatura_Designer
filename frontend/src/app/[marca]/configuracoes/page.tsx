'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import ConfirmDeleteBrandModal from '@/components/shared/ConfirmDeleteBrandModal';
import styles from './configuracoes.module.css';
import { api } from '@/lib/api/client';

export default function ConfiguracoesPage() {
  const params = useParams();
  const router = useRouter();
  const marca = decodeURIComponent(params.marca as string);
  const slug = params.marca as string;

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleting, setDeleting] = useState(false);

  const handleDeleteBrand = async () => {
    if (deleteConfirm !== marca) return;
    setDeleting(true);
    try {
      await api.delete(`/brands/${slug}`);
      router.push('/galeria');
    } catch {
      setDeleting(false);
    }
  };

  const closeModal = () => {
    if (deleting) return;
    setShowDeleteModal(false);
    setDeleteConfirm('');
  };

  return (
    <div>
      <PageHeader
        title="Geral do projeto"
        description="Nome, endereço e exclusão. Cérebro, Identidade visual e Fotos e arquivos ficam no menu do projeto."
      />

      <dl className={styles.facts}>
        <div className={styles.factRow}>
          <dt>Endereço</dt>
          <dd><code>/{params.marca}</code></dd>
        </div>
      </dl>

      <div className={styles.dangerZone}>
        <h3 className={styles.dangerTitle}>Zona de perigo</h3>
        <div className={styles.dangerRow}>
          <div>
            <p className={styles.dangerLabel}>Apagar marca</p>
            <p className={styles.dangerDesc}>Remove permanentemente a marca e todo o seu conteúdo.</p>
          </div>
          <Button size="sm" onClick={() => setShowDeleteModal(true)} style={{ backgroundColor: 'transparent', borderColor: 'var(--color-error)', color: 'var(--color-error)' }}>
            <Trash2 size={14} />
            Apagar marca
          </Button>
        </div>
      </div>

      {showDeleteModal && (
        <ConfirmDeleteBrandModal
          brandName={marca}
          confirmText={deleteConfirm}
          onConfirmTextChange={setDeleteConfirm}
          deleting={deleting}
          onClose={closeModal}
          onConfirm={() => void handleDeleteBrand()}
        />
      )}
    </div>
  );
}
