'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError } from '@/lib/api/client';
import {
  fetchBrandCached,
  invalidateBrandCache,
  subscribeBrandCache,
  type CachedBrand,
} from '@/lib/brand/brandFetchCache';
import {
  can as canDo,
  isReadOnly as roleIsReadOnly,
  permissionHint,
  type BrandAction,
  type BrandRole,
} from '@/lib/navigation/permissions';

interface BrandPermissions {
  slug: string;
  brand: CachedBrand | null;
  role: BrandRole | undefined;
  loading: boolean;
  error: string;
  /** Pode executar a ação nesta marca? Enquanto carrega, retorna false. */
  can: (action: BrandAction) => boolean;
  /** Atalho: o usuário só consegue ver (VIEWER). */
  readOnly: boolean;
  /** Mensagem para tooltip do controle desabilitado. */
  hint: string;
  refresh: () => void;
}

const BrandPermissionsContext = createContext<BrandPermissions | null>(null);

interface BrandState {
  slug: string | null;
  brand: CachedBrand | null;
  role: BrandRole | undefined;
  error: string;
}

/**
 * Carrega os dados e o papel do usuário na marca uma única vez (com deduplicação de fetch),
 * no layout, e distribui para as páginas.
 */
export function BrandPermissionsProvider({
  slug,
  children,
}: {
  slug: string;
  children: React.ReactNode;
}) {
  const [state, setState] = useState<BrandState>({
    slug: null,
    brand: null,
    role: undefined,
    error: '',
  });
  const [refreshTick, setRefreshTick] = useState(0);
  const router = useRouter();

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    fetchBrandCached(slug, { force: refreshTick > 0 })
      .then((brand) => {
        if (cancelled) return;
        setState({ slug, brand, role: brand.myRole, error: '' });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          slug,
          brand: null,
          role: undefined,
          error: err instanceof Error ? err.message : 'Erro inesperado',
        });
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          router.replace('/galeria?erro=marca-invalida');
        }
      });

    const unsub = subscribeBrandCache((updatedSlug, updatedBrand) => {
      if (updatedSlug === slug && !cancelled) {
        setState({ slug, brand: updatedBrand, role: updatedBrand.myRole, error: '' });
      }
    });

    return () => {
      cancelled = true;
      unsub();
    };
  }, [slug, refreshTick, router]);

  const refresh = useCallback(() => {
    if (slug) invalidateBrandCache(slug);
    setRefreshTick((n) => n + 1);
  }, [slug]);

  const loading = Boolean(slug) && state.slug !== slug;
  const isCurrent = state.slug === slug;

  const value = useMemo<BrandPermissions>(
    () => ({
      slug,
      brand: isCurrent ? state.brand : null,
      role: isCurrent ? state.role : undefined,
      loading,
      error: isCurrent ? state.error : '',
      can: (action) => (loading ? false : canDo(isCurrent ? state.role : undefined, action)),
      readOnly: roleIsReadOnly(isCurrent ? state.role : undefined),
      hint: permissionHint(isCurrent ? state.role : undefined),
      refresh,
    }),
    [slug, isCurrent, state.brand, state.role, state.error, loading, refresh],
  );

  return (
    <BrandPermissionsContext.Provider value={value}>{children}</BrandPermissionsContext.Provider>
  );
}

export function useOptionalBrandContext(): BrandPermissions | null {
  return useContext(BrandPermissionsContext);
}

export function useBrandPermissions(): BrandPermissions {
  const ctx = useContext(BrandPermissionsContext);
  if (!ctx) {
    throw new Error('useBrandPermissions precisa estar dentro de <BrandPermissionsProvider>');
  }
  return ctx;
}
