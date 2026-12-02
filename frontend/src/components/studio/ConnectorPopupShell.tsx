'use client';

import type { ReactNode } from 'react';
import { Loader2, X } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import styles from './ConnectorPopup.module.css';

interface ConnectorPopupShellProps {
  title: string;
  badgeColor: string;
  badgeIcon: ReactNode;
  wide?: boolean;
  status: 'loading' | 'connected' | 'disconnected' | 'error';
  errorMessage: string;
  disconnectedContent: ReactNode;
  onClose: () => void;
  children: ReactNode;
  afterPopup?: ReactNode;
}

export function ConnectorPopupShell({
  title,
  badgeColor,
  badgeIcon,
  wide,
  status,
  errorMessage,
  disconnectedContent,
  onClose,
  children,
  afterPopup,
}: ConnectorPopupShellProps) {
  return (
    <Modal
      onClose={onClose}
      ariaLabel={title}
      overlayClassName={styles.overlay}
      contentClassName={wide ? `${styles.popup} ${styles.popupWide}` : styles.popup}
      afterContent={afterPopup}
    >
      <div className={styles.header}>
        <div className={styles.headerTitleGroup}>
          <div className={styles.headerIconBadge} style={{ background: badgeColor }}>
            {badgeIcon}
          </div>
          <span className={styles.headerTitle}>{title}</span>
        </div>
        <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Fechar">
          <X size={16} />
        </button>
      </div>

      {status === 'loading' && (
        <div className={styles.center}>
          <Loader2 size={22} className={styles.spin} style={{ color: 'var(--color-text-tertiary)' }} />
        </div>
      )}

      {status === 'error' && (
        <div className={styles.center}>
          <p className={`${styles.centerText} ${styles.centerTextError}`}>{errorMessage}</p>
        </div>
      )}

      {status === 'disconnected' && <div className={styles.center}>{disconnectedContent}</div>}

      {status === 'connected' && children}
    </Modal>
  );
}
