'use client';

import React, { useEffect, useRef } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import styles from './Toast.module.css';

interface ToastProps {
  message: string;
  type?: 'success' | 'error';
  onClose: () => void;
  duration?: number;
}

export default function Toast({ message, type = 'success', onClose, duration = 3500 }: ToastProps) {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (duration <= 0) return;
    const timer = setTimeout(() => {
      onCloseRef.current();
    }, duration);
    return () => clearTimeout(timer);
  }, [duration]);

  return (
    <div
      className={`${styles.toast} ${styles[type]}`}
      role={type === 'error' ? 'alert' : 'status'}
      aria-live={type === 'error' ? 'assertive' : 'polite'}
    >
      <div className={styles.icon} aria-hidden="true">
        {type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
      </div>
      <span className={styles.message}>{message}</span>
      <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Fechar aviso">
        <X size={14} />
      </button>
    </div>
  );
}
