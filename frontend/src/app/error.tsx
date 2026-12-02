'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { captureException } from '@/lib/sentry';

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    void captureException(error, { boundary: 'app/error', digest: error.digest });
  }, [error]);

  return (
    <div
      style={{
        minHeight: '60vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '16px',
        padding: '32px',
        textAlign: 'center',
      }}
    >
      <h1 style={{ fontSize: '1.5rem', fontWeight: 600, color: 'var(--color-text)' }}>
        Algo deu errado nesta página
      </h1>
      <p style={{ maxWidth: '460px', color: 'var(--color-text-secondary)', fontSize: '0.9375rem' }}>
        Ocorreu um erro inesperado ao carregar a tela. Você pode tentar novamente agora ou voltar para seus projetos.
      </p>
      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
        <button
          type="button"
          onClick={() => reset()}
          style={{
            padding: '10px 18px',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'var(--color-accent)',
            color: '#ffffff',
            border: 'none',
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          Tentar novamente
        </button>
        <Link
          href="/projetos"
          style={{
            padding: '10px 18px',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-border)',
            color: 'var(--color-text)',
            textDecoration: 'none',
            fontWeight: 500,
          }}
        >
          Ir para Projetos
        </Link>
      </div>
    </div>
  );
}
