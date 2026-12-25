import type { Metadata } from 'next';
import { API_BASE } from '@/lib/api/client';
import type { PublicPresentation } from '@/lib/design/presentationHosting';
import PublicPresentationClient from './PublicPresentationClient';

async function loadPublicPresentationServer(slug: string): Promise<PublicPresentation | null> {
  try {
    const res = await fetch(`${API_BASE}/public/presentations/${encodeURIComponent(slug)}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as
      | PublicPresentation
      | { data?: PublicPresentation }
      | null;
    if (!json || typeof json !== 'object') return null;
    const payload = 'data' in json && json.data ? json.data : (json as PublicPresentation);
    return payload?.content ? payload : null;
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadPublicPresentationServer(slug);
  const title = data?.name?.trim() || 'Apresentação — Designer Assinatura';
  const description = data?.name?.trim()
    ? `Apresentação: ${data.name.trim()}`
    : 'Apresentação hospedada no Designer Assinatura.';

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export default async function ApresentacaoPublicaPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const initialData = await loadPublicPresentationServer(slug);
  return <PublicPresentationClient slug={slug} initialData={initialData} />;
}
