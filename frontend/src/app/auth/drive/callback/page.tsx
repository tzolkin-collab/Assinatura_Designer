'use client';

import { useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { API_BASE } from '@/lib/api/client';

function CallbackHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const error = searchParams.get('error');

    // Constrói a URL de callback do backend (API_BASE já inclui o prefixo /api)
    const redirectUrl = new URL(`${API_BASE}/google/callback`);
    if (code) redirectUrl.searchParams.set('code', code);
    if (state) redirectUrl.searchParams.set('state', state);
    if (error) redirectUrl.searchParams.set('error', error);

    // Redireciona o navegador para o backend processar os tokens
    window.location.href = redirectUrl.toString();
  }, [router, searchParams]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', fontFamily: 'sans-serif', color: '#4b5563' }}>
      <div style={{ border: '4px solid #f3f3f3', borderTop: '4px solid #c2410c', borderRadius: '50%', width: '40px', height: '40px', animation: 'spin 1s linear infinite' }} />
      <p style={{ marginTop: '16px' }}>Conectando com o Google Drive...</p>
    </div>
  );
}

export default function GoogleDriveCallbackPage() {
  return (
    <Suspense fallback={
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', fontFamily: 'sans-serif', color: '#4b5563' }}>
        <p>Carregando...</p>
      </div>
    }>
      <CallbackHandler />
    </Suspense>
  );
}
