'use client';

import { useEffect, useState } from 'react';
import { getAuthToken } from '@/lib/api/authSession';
import { getApiErrorMessage } from '@/lib/api/client';
import type { HtmlDesignPostContent } from '@/lib/design/content';
import { fetchPublicPresentation, type PublicPresentation } from '@/lib/design/presentationHosting';
import PresentationViewer from '@/components/presentation-viewer/PresentationViewer';
import styles from './apresentacao.module.css';

interface PublicPresentationClientProps {
  slug: string;
  initialData: PublicPresentation | null;
}

export default function PublicPresentationClient({
  slug,
  initialData,
}: PublicPresentationClientProps) {
  const [data, setData] = useState<PublicPresentation | null>(initialData);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!initialData);

  useEffect(() => {
    const hasAuth = Boolean(getAuthToken());
    if (initialData && !hasAuth) return;

    let cancelled = false;
    fetchPublicPresentation(slug)
      .then((fresh) => {
        if (!cancelled) {
          setData(fresh);
          setError('');
        }
      })
      .catch((e: unknown) => {
        if (!cancelled && !initialData) {
          setError(getApiErrorMessage(e, 'Esta apresentação não está disponível.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [slug, initialData]);

  if (loading) {
    return <div className={styles.status}>Carregando…</div>;
  }

  if (error || !data || !data.content) {
    return (
      <div className={styles.status}>
        <p>{error || 'Apresentação não encontrada.'}</p>
      </div>
    );
  }

  return (
    <PresentationViewer
      slug={slug}
      name={data.name}
      content={data.content as HtmlDesignPostContent}
      hostingConfig={data.hostingConfig}
      isOwner={data.isOwner}
      postId={data.postId}
      chatEnabledInitial={data.chat.enabled}
    />
  );
}
