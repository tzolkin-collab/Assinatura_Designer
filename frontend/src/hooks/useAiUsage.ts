import { useCallback, useEffect, useState } from 'react';
import type { AiBilling, AiUsage } from '@/types';
import { api, getApiErrorMessage } from '@/lib/api/client';

interface AiUsageState {
  slug: string | null;
  usage: AiUsage | null;
  error: string;
}

/** Consumo de IA de HOJE desta marca — para o widget de transparência. */
export function useAiUsage(slug: string) {
  const [state, setState] = useState<AiUsageState>({
    slug: null,
    usage: null,
    error: '',
  });
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    api
      .get<AiUsage>(`/brands/${slug}/ai-usage`)
      .then((usage) => {
        if (!cancelled) {
          setState({ slug, usage, error: '' });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          slug,
          usage: null,
          error: getApiErrorMessage(err, 'Erro inesperado'),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [slug, refreshTick]);

  const refresh = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  const isCurrent = state.slug === slug;
  return {
    usage: isCurrent ? state.usage : null,
    loading: Boolean(slug) && !isCurrent,
    error: isCurrent ? state.error : '',
    refresh,
  };
}

interface AiBillingState {
  key: string | null;
  billing: AiBilling | null;
  error: string;
}

/** Billing mensal por modelo desta marca. `month` no formato YYYY-MM (default: mês atual). */
export function useAiBilling(slug: string, month?: string) {
  const requestKey = slug ? `${slug}:${month ?? ''}` : '';
  const [state, setState] = useState<AiBillingState>({
    key: null,
    billing: null,
    error: '',
  });

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    const qs = month ? `?month=${encodeURIComponent(month)}` : '';

    api
      .get<AiBilling>(`/brands/${slug}/ai-usage/billing${qs}`)
      .then((billing) => {
        if (!cancelled) {
          setState({ key: requestKey, billing, error: '' });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          key: requestKey,
          billing: null,
          error: getApiErrorMessage(err, 'Erro inesperado'),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [slug, month, requestKey]);

  const isCurrent = state.key === requestKey;
  return {
    billing: isCurrent ? state.billing : null,
    loading: Boolean(slug) && !isCurrent,
    error: isCurrent ? state.error : '',
  };
}
