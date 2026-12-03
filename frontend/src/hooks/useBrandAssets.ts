'use client';

import { useCallback, useEffect, useState } from 'react';
import type { BrandAsset } from '@/types';
import { api, getApiErrorMessage } from '@/lib/api/client';

export type { BrandAsset };

interface BrandAssetsState {
  slug: string | null;
  assets: BrandAsset[];
  error: string;
}

/**
 * Biblioteca de mídia da marca.
 *
 * O upload vai para /brands/:slug/assets — a biblioteca de verdade, que grava uma
 * linha em `Asset` e devolve uma URL permanente do R2. NÃO usar /upload aqui: aquela
 * rota é genérica, joga o arquivo num balde solto e o asset não fica reutilizável.
 */
export function useBrandAssets(slug: string) {
  const [state, setState] = useState<BrandAssetsState>({
    slug: null,
    assets: [],
    error: '',
  });
  const [uploading, setUploading] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);

  const refresh = useCallback(async () => {
    if (!slug) return;
    try {
      const data = await api.get<BrandAsset[]>(`/brands/${slug}/assets`);
      setState({ slug, assets: data ?? [], error: '' });
    } catch (e) {
      setState((prev) => ({
        ...prev,
        slug,
        error: getApiErrorMessage(e, 'Não foi possível carregar a biblioteca.'),
      }));
    }
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    api
      .get<BrandAsset[]>(`/brands/${slug}/assets`)
      .then((data) => {
        if (!cancelled) {
          setState({ slug, assets: data ?? [], error: '' });
        }
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setState((prev) => ({
          ...prev,
          slug,
          error: getApiErrorMessage(e, 'Não foi possível carregar a biblioteca.'),
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [slug, refreshTick]);

  const upload = useCallback(
    async (file: File): Promise<BrandAsset | null> => {
      setUploading(true);
      try {
        const asset = await api.uploadFile<BrandAsset>(`/brands/${slug}/assets`, file);
        setRefreshTick((n) => n + 1);
        await refresh();
        return asset;
      } catch (e) {
        setState((prev) => ({
          ...prev,
          error: getApiErrorMessage(e, 'Falha ao enviar o arquivo.'),
        }));
        return null;
      } finally {
        setUploading(false);
      }
    },
    [slug, refresh],
  );

  const isCurrent = state.slug === slug;
  return {
    assets: isCurrent ? state.assets : [],
    loading: Boolean(slug) && !isCurrent,
    uploading,
    error: isCurrent ? state.error : '',
    upload,
    refresh,
  };
}
