import type { Brand } from '@/types';
import { api } from '@/lib/api/client';
import type { BrandRole } from '@/lib/navigation/permissions';

export type CachedBrand = Brand & { myRole?: BrandRole };

interface CacheEntry {
  data: CachedBrand;
  expiresAt: number;
}

const BRAND_CACHE_TTL_MS = 30_000;
const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<CachedBrand>>();
const listeners = new Set<(slug: string, brand: CachedBrand) => void>();

export function getCachedBrand(slug: string): CachedBrand | null {
  const entry = cache.get(slug);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(slug);
    return null;
  }
  return entry.data;
}

export function invalidateBrandCache(slug?: string): void {
  if (slug) {
    cache.delete(slug);
    inflight.delete(slug);
    return;
  }
  cache.clear();
  inflight.clear();
}

export function subscribeBrandCache(listener: (slug: string, brand: CachedBrand) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function fetchBrandCached<T = CachedBrand>(
  slug: string,
  options?: { force?: boolean; requireAuth?: boolean | 'optional' },
): Promise<T> {
  if (!slug) {
    throw new Error('Brand slug is required');
  }

  if (!options?.force) {
    const cached = getCachedBrand(slug);
    if (cached) return cached as T;

    const pending = inflight.get(slug);
    if (pending) return pending as Promise<T>;
  }

  const req = api
    .get<CachedBrand>(`/brands/${slug}`, { requireAuth: options?.requireAuth ?? true })
    .then((brand) => {
      cache.set(slug, { data: brand, expiresAt: Date.now() + BRAND_CACHE_TTL_MS });
      for (const listener of listeners) {
        listener(slug, brand);
      }
      return brand;
    })
    .finally(() => {
      inflight.delete(slug);
    });

  inflight.set(slug, req);
  return req as Promise<T>;
}
