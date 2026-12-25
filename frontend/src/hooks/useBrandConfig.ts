import { useEffect, useState } from 'react';
import type { BrandConfig } from '@/types';
import { api, getApiErrorMessage } from '@/lib/api/client';

interface BrandConfigState {
  slug: string | null;
  config: BrandConfig | null;
  error: string;
}

export function useBrandConfig(slug: string) {
  const [state, setState] = useState<BrandConfigState>({
    slug: null,
    config: null,
    error: '',
  });

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    api
      .get<BrandConfig>(`/settings/${slug}/config`)
      .then((config) => {
        if (!cancelled) {
          setState({ slug, config, error: '' });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          slug,
          config: null,
          error: getApiErrorMessage(err, 'Erro inesperado'),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [slug]);

  const isCurrent = state.slug === slug;
  return {
    config: isCurrent ? state.config : null,
    loading: Boolean(slug) && !isCurrent,
    error: isCurrent ? state.error : '',
  };
}

export const useConfig = useBrandConfig;
