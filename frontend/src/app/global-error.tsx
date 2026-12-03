'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { captureException } from '@/lib/sentry';

export default function GlobalErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    void captureException(error, { boundary: 'app/global-error', digest: error.digest });
  }, [error]);

  return (
    <html lang="pt-BR">
      <body
        style={{
          margin: 0,
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          backgroundColor: '#ffffff',
          color: '#0a0a0a',
        }}
      >
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '16px',
            padding: '32px',
            textAlign: 'center',
          }}
        >
          <h1 style={{ fontSize: '1.5rem', fontWeight: 600, margin: 0 }}>
            Erro inesperado no aplicativo
          </h1>
          <p style={{ maxWidth: '440px', color: '#52524f', fontSize: '0.9375rem', margin: 0 }}>
            Não foi possível continuar esta ação. Recarregue a página para tentar novamente.
          </p>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                padding: '10px 18px',
                borderRadius: '6px',
                backgroundColor: '#0a0a0a',
                color: '#ffffff',
                border: 'none',
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Recarregar
            </button>
            <Link
              href="/projetos"
              style={{
                padding: '10px 18px',
                borderRadius: '6px',
                border: '1px solid #e7e7e5',
                color: '#0a0a0a',
                textDecoration: 'none',
                fontWeight: 500,
              }}
            >
              Ir para Projetos
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
