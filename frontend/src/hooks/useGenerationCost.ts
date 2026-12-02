'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getApiErrorMessage } from '@/lib/api/client';
import type { GenerationCost } from '@/lib/format/generationCost';

interface State {
  /** De qual post é `cost`: ao trocar de post, o valor do anterior não pode aparecer no novo. */
  forPostId: string | undefined;
  cost: GenerationCost | null;
  loading: boolean;
  error: string | null;
}

/**
 * Busca o custo estimado do deck (GET /posts/:id/cost).
 *
 * `refreshKey` refaz a busca quando muda (ex.: terminou uma geração, entrou um slide,
 * acabou uma edição por IA). Ao refazer, o valor anterior continua na tela até o novo
 * chegar — piscar um spinner a cada slide durante uma geração seria pior que o número
 * defasado por um instante.
 */
export function useGenerationCost(postId: string | undefined, refreshKey?: string | number) {
  const [state, setState] = useState<State>({
    forPostId: postId,
    cost: null,
    loading: Boolean(postId),
    error: null,
  });
  const [manualTick, setManualTick] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!postId) return;
    const mine = ++seq.current;
    let cancelled = false;

    api
      .get<GenerationCost>(`/posts/${postId}/cost`)
      .then((cost) => {
        if (mine === seq.current && !cancelled) {
          setState({ forPostId: postId, cost, loading: false, error: null });
        }
      })
      .catch((err: unknown) => {
        if (mine !== seq.current || cancelled) return;
        setState((s) => ({
          ...s,
          forPostId: postId,
          loading: false,
          error: getApiErrorMessage(err, 'Não consegui carregar o custo estimado.'),
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [postId, refreshKey, manualTick]);

  const refresh = useCallback(() => {
    setManualTick((n) => n + 1);
  }, []);

  const current = state.forPostId === postId;
  return {
    cost: current ? state.cost : null,
    loading: Boolean(postId) && (!current || state.loading),
    error: current ? state.error : null,
    refresh,
  };
}
