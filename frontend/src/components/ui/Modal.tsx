'use client';

import React, { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement,
  );
}

export interface ModalProps {
  onClose: () => void;
  children: React.ReactNode;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  role?: 'dialog' | 'alertdialog';
  disableClose?: boolean;
  overlayClassName?: string;
  contentClassName?: string;
  contentStyle?: React.CSSProperties;
  afterContent?: React.ReactNode;
  /** Camada do overlay padrão. Só vale quando não há `overlayClassName`. */
  zIndex?: string;
}

// Pilha dos modais abertos. Com um modal sobre outro, só o de cima responde ao teclado: sem isto o Esc
// fechava os dois e o Tab do modal de baixo roubava o foco do de cima.
const openModals: symbol[] = [];

export default function Modal({
  onClose,
  children,
  ariaLabel,
  ariaLabelledBy,
  role = 'dialog',
  disableClose = false,
  overlayClassName,
  contentClassName,
  contentStyle,
  afterContent,
  zIndex,
}: ModalProps) {
  const contentRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const container = contentRef.current;

    if (container && !container.contains(document.activeElement)) {
      // `data-autofocus` marca um elemento que não é campo (um título com tabIndex -1) como o foco inicial.
      const autoFocusTarget = container.querySelector<HTMLElement>('[autofocus], [data-autofocus]');
      const firstFocusable = autoFocusTarget ?? getFocusableElements(container)[0] ?? container;
      firstFocusable.focus();
    }

    const token = Symbol('modal');
    openModals.push(token);

    const onKeyDown = (e: KeyboardEvent) => {
      if (openModals[openModals.length - 1] !== token) return;
      if (e.key === 'Escape') {
        if (!disableClose) {
          e.preventDefault();
          onCloseRef.current();
        }
        return;
      }

      if (e.key === 'Tab' && container) {
        const focusables = getFocusableElements(container);
        if (focusables.length === 0) {
          e.preventDefault();
          container.focus();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (e.shiftKey) {
          if (document.activeElement === first || !container.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !container.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      const at = openModals.indexOf(token);
      if (at !== -1) openModals.splice(at, 1);
      if (previouslyFocused && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  }, [disableClose]);

  const fallbackOverlayStyle: React.CSSProperties | undefined = overlayClassName
    ? undefined
    : {
        position: 'fixed',
        inset: 0,
        zIndex: (zIndex ?? 'var(--z-modal, 1000)') as unknown as number,
        backgroundColor: 'rgba(10, 10, 10, 0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      };

  const fallbackContentStyle: React.CSSProperties | undefined = contentClassName
    ? contentStyle
    : {
        backgroundColor: 'var(--color-surface, #ffffff)',
        color: 'var(--color-text, #0a0a0a)',
        borderRadius: 'var(--radius-xl, 8px)',
        border: '1px solid var(--color-border, #e7e7e5)',
        boxShadow: 'var(--shadow-xl, 0 24px 56px rgba(10, 10, 10, 0.12))',
        width: '100%',
        maxWidth: '460px',
        padding: '24px',
        ...contentStyle,
      };

  return (
    <div
      className={overlayClassName}
      style={fallbackOverlayStyle}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !disableClose) {
          onCloseRef.current();
        }
      }}
    >
      <div
        ref={contentRef}
        className={contentClassName}
        style={fallbackContentStyle}
        role={role}
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        tabIndex={-1}
      >
        {children}
      </div>
      {afterContent}
    </div>
  );
}
