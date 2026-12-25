'use client';

import { X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import modal from '@/styles/modal.module.css';
import styles from './ConfirmDeleteBrandModal.module.css';

interface ConfirmDeleteBrandModalProps {
  brandName: string;
  confirmText: string;
  onConfirmTextChange: (value: string) => void;
  deleting: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export default function ConfirmDeleteBrandModal({
  brandName,
  confirmText,
  onConfirmTextChange,
  deleting,
  onClose,
  onConfirm,
}: ConfirmDeleteBrandModalProps) {
  const canConfirm = confirmText === brandName && !deleting;

  return (
    <Modal
      onClose={onClose}
      disableClose={deleting}
      role="dialog"
      ariaLabelledBy="confirm-delete-brand-title"
      overlayClassName={modal.overlay}
      contentClassName={modal.card}
    >
        <div className={modal.header}>
          <h2 id="confirm-delete-brand-title" className={modal.title}>
            Apagar marca
          </h2>
          <button
            type="button"
            className={modal.closeBtn}
            onClick={onClose}
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <div className={styles.warning}>
          <p>
            Esta ação é <strong>irreversível</strong>. Todos os posts, pastas e configurações de{' '}
            <strong>{brandName}</strong> serão apagados permanentemente.
          </p>
          <p className={styles.confirmLabel}>
            Digite <strong>{brandName}</strong> para confirmar:
          </p>
          <input
            className={styles.input}
            value={confirmText}
            onChange={(e) => onConfirmTextChange(e.target.value)}
            placeholder={brandName}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && canConfirm) onConfirm();
            }}
          />
        </div>

        <div className={modal.actions}>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={deleting}>
            Cancelar
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!canConfirm}
            onClick={onConfirm}
            style={{ backgroundColor: '#ef4444', borderColor: '#ef4444' }}
          >
            {deleting ? 'Apagando...' : 'Apagar marca'}
          </Button>
        </div>
    </Modal>
  );
}
