'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import Modal from './Modal';
import Toast from './Toast';
import Button from './Button';

export type FeedbackToastType = 'success' | 'error';

export interface ConfirmOptions {
  title?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ToastItem {
  id: number;
  message: string;
  type: FeedbackToastType;
}

interface ConfirmRequest {
  message: string;
  title: string;
  confirmLabel: string;
  cancelLabel: string;
  danger: boolean;
  resolve: (accepted: boolean) => void;
}

interface AppFeedbackContextValue {
  toast: (message: string, type?: FeedbackToastType) => void;
  confirm: (message: string, options?: ConfirmOptions) => Promise<boolean>;
}

const AppFeedbackContext = createContext<AppFeedbackContextValue | null>(null);

type FeedbackHandler = AppFeedbackContextValue;
let activeHandler: FeedbackHandler | null = null;

export function showToast(message: string, type: FeedbackToastType = 'success'): void {
  if (activeHandler) {
    activeHandler.toast(message, type);
  }
}

export function confirmAction(message: string, options?: ConfirmOptions): Promise<boolean> {
  if (activeHandler) {
    return activeHandler.confirm(message, options);
  }
  return Promise.resolve(false);
}

export function useAppFeedback(): AppFeedbackContextValue {
  const ctx = useContext(AppFeedbackContext);
  if (!ctx) {
    return {
      toast: showToast,
      confirm: confirmAction,
    };
  }
  return ctx;
}

export default function AppFeedbackProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pendingConfirm, setPendingConfirm] = useState<ConfirmRequest | null>(null);
  const nextIdRef = useRef(1);
  const pendingConfirmRef = useRef<ConfirmRequest | null>(null);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toast = useCallback((message: string, type: FeedbackToastType = 'success') => {
    const id = nextIdRef.current++;
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
  }, []);

  const confirm = useCallback((message: string, options?: ConfirmOptions): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      if (pendingConfirmRef.current) {
        pendingConfirmRef.current.resolve(false);
      }
      const req: ConfirmRequest = {
        message,
        title: options?.title ?? 'Confirmar ação',
        confirmLabel: options?.confirmLabel ?? 'Confirmar',
        cancelLabel: options?.cancelLabel ?? 'Cancelar',
        danger: options?.danger ?? false,
        resolve,
      };
      pendingConfirmRef.current = req;
      setPendingConfirm(req);
    });
  }, []);

  const closeConfirm = useCallback((accepted: boolean) => {
    const current = pendingConfirmRef.current;
    pendingConfirmRef.current = null;
    setPendingConfirm(null);
    current?.resolve(accepted);
  }, []);

  useEffect(() => {
    const handler: FeedbackHandler = { toast, confirm };
    activeHandler = handler;
    return () => {
      if (activeHandler === handler) {
        activeHandler = null;
      }
      if (pendingConfirmRef.current) {
        pendingConfirmRef.current.resolve(false);
        pendingConfirmRef.current = null;
      }
    };
  }, [toast, confirm]);

  const value = useMemo<AppFeedbackContextValue>(() => ({ toast, confirm }), [toast, confirm]);

  const activeToast = toasts[toasts.length - 1];

  return (
    <AppFeedbackContext.Provider value={value}>
      {children}

      {activeToast && (
        <Toast
          key={activeToast.id}
          message={activeToast.message}
          type={activeToast.type}
          onClose={() => dismissToast(activeToast.id)}
        />
      )}

      {pendingConfirm && (
        <Modal
          role="alertdialog"
          ariaLabelledBy="app-feedback-confirm-title"
          zIndex="var(--z-confirm, 1500)"
          onClose={() => closeConfirm(false)}
        >
          <h2
            id="app-feedback-confirm-title"
            style={{
              margin: '0 0 8px 0',
              fontSize: '1.0625rem',
              fontWeight: 600,
              color: 'var(--color-text)',
            }}
          >
            {pendingConfirm.title}
          </h2>
          <p
            style={{
              margin: '0 0 20px 0',
              fontSize: '0.9375rem',
              lineHeight: 1.5,
              color: 'var(--color-text-secondary)',
              whiteSpace: 'pre-line',
            }}
          >
            {pendingConfirm.message}
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <Button type="button" variant="secondary" size="sm" onClick={() => closeConfirm(false)}>
              {pendingConfirm.cancelLabel}
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => closeConfirm(true)}
              style={
                pendingConfirm.danger
                  ? { backgroundColor: 'var(--color-error)', borderColor: 'var(--color-error)', color: '#ffffff' }
                  : undefined
              }
            >
              {pendingConfirm.confirmLabel}
            </Button>
          </div>
        </Modal>
      )}
    </AppFeedbackContext.Provider>
  );
}
