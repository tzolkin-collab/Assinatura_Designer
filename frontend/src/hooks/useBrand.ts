import { useEffect, useState } from 'react';
import type { Brand } from '@/types';
import { getApiErrorMessage, isAbortError } from '@/lib/api/client';
import { fetchBrandCached } from '@/lib/brand/brandFetchCache';
import { useOptionalBrandContext } from './useBrandPermissions';

interface BrandState {
  slug: string | null;
  brand: Brand | null;
  error: string;
}

export function useBrand(slug: string) {
  const ctx = useOptionalBrandContext();
  const hasMatchingContext = Boolean(ctx && ctx.slug === slug);

  const [state, setState] = useState<BrandState>({
    slug: null,
    brand: null,
    error: '',
  });

  useEffect(() => {
    if (!slug || hasMatchingContext) return;
    let cancelled = false;

    fetchBrandCached(slug)
      .then((brand) => {
        if (!cancelled) setState({ slug, brand, error: '' });
      })
      .catch((err: unknown) => {
        if (cancelled || isAbortError(err)) return;
        setState({
          slug,
          brand: null,
          error: getApiErrorMessage(err, 'Erro inesperado'),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [slug, hasMatchingContext]);

  if (hasMatchingContext && ctx) {
    return {
      brand: ctx.brand,
      loading: ctx.loading,
      error: ctx.error,
    };
  }

  const isCurrent = state.slug === slug;
  return {
    brand: isCurrent ? state.brand : null,
    loading: Boolean(slug) && !isCurrent,
    error: isCurrent ? state.error : '',
  };
}
