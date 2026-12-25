import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGet = vi.hoisted(() => vi.fn());

vi.mock('@/lib/api/client', () => ({
  api: {
    get: mockGet,
  },
}));

import {
  fetchBrandCached,
  getCachedBrand,
  invalidateBrandCache,
  subscribeBrandCache,
} from './brandFetchCache';

describe('brandFetchCache', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invalidateBrandCache();
  });

  it('deduplica chamadas simultâneas para GET /brands/:slug em apenas 1 request', async () => {
    let resolveReq!: (value: { id: string; name: string; slug: string }) => void;
    mockGet.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveReq = resolve;
        }),
    );

    const listener = vi.fn();
    const unsub = subscribeBrandCache(listener);

    const p1 = fetchBrandCached('marca-a');
    const p2 = fetchBrandCached('marca-a');
    const p3 = fetchBrandCached('marca-a');

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGet).toHaveBeenCalledWith('/brands/marca-a', { requireAuth: true });

    const payload = { id: 'b1', name: 'Marca A', slug: 'marca-a' };
    resolveReq(payload);

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1).toEqual(payload);
    expect(r2).toEqual(payload);
    expect(r3).toEqual(payload);
    expect(getCachedBrand('marca-a')).toEqual(payload);
    expect(listener).toHaveBeenCalledWith('marca-a', payload);

    // Nova leitura dentro do TTL também vem do cache sem outro fetch.
    const r4 = await fetchBrandCached('marca-a');
    expect(r4).toEqual(payload);
    expect(mockGet).toHaveBeenCalledTimes(1);

    unsub();
  });

  it('invalida o cache quando solicitado e dispara novo fetch', async () => {
    mockGet
      .mockResolvedValueOnce({ id: 'b1', name: 'Antes', slug: 'marca-b' })
      .mockResolvedValueOnce({ id: 'b1', name: 'Depois', slug: 'marca-b' });

    const first = await fetchBrandCached('marca-b');
    expect(first.name).toBe('Antes');

    invalidateBrandCache('marca-b');
    expect(getCachedBrand('marca-b')).toBeNull();

    const second = await fetchBrandCached('marca-b');
    expect(second.name).toBe('Depois');
    expect(mockGet).toHaveBeenCalledTimes(2);
  });
});
