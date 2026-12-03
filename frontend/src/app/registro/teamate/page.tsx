'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import styles from '../../login/login.module.css';

function TeamateInviteRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token');

  useEffect(() => {
    if (token) {
      router.replace(`/convite/${encodeURIComponent(token)}`);
    }
  }, [router, token]);

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <p className={styles.hint}>
          {token
            ? 'Redirecionando para o aceite do convite…'
            : 'Este link de convite não tem código. Peça a quem te convidou para enviar o endereço completo.'}
        </p>
      </div>
    </div>
  );
}

/**
 * Rota legada `/registro/teamate?token=…` mantida apenas para links antigos,
 * redirecionando para o fluxo atual `/convite/[token]`.
 */
export default function RegistroTeamatePage() {
  return (
    <Suspense
      fallback={
        <div className={styles.page}>
          <div className={styles.card}>
            <p className={styles.hint}>Carregando…</p>
          </div>
        </div>
      }
    >
      <TeamateInviteRedirect />
    </Suspense>
  );
}
