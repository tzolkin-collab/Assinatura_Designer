import { useCallback, useEffect, useState } from 'react';
import type { BrandPostsOptions, Post } from '@/types';
import { api, getApiErrorMessage } from '@/lib/api/client';
import { brandPostsPath } from '@/lib/brand/brandPostsPath';

interface BrandPostsState {
  key: string | null;
  posts: Post[];
  error: string;
}

export function useBrandPosts(slug: string, options: BrandPostsOptions = {}) {
  const path = brandPostsPath(slug, options.view);
  const requestKey = slug ? `${slug}:${path}` : '';

  const [state, setState] = useState<BrandPostsState>({
    key: null,
    posts: [],
    error: '',
  });
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;

    api
      .get<Post[]>(path)
      .then((posts) => {
        if (!cancelled) {
          setState({ key: requestKey, posts, error: '' });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          key: requestKey,
          posts: [],
          error: getApiErrorMessage(err, 'Erro inesperado'),
        });
      });

    return () => {
      cancelled = true;
    };
  }, [slug, path, requestKey, refreshTick]);

  const mutate = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  const isCurrent = state.key === requestKey;
  const posts = isCurrent ? state.posts : [];

  // Auto-refresh enquanto algum post estiver GENERATING (ex.: recém-criado na Fábrica).
  const hasGenerating = posts.some((p) => p.status === 'GENERATING');
  useEffect(() => {
    if (!slug || !hasGenerating) return;
    let cancelled = false;
    const interval = setInterval(() => {
      api
        .get<Post[]>(path)
        .then((next) => {
          if (!cancelled) {
            setState((prev) => ({ ...prev, key: requestKey, posts: next }));
          }
        })
        .catch(() => {});
    }, 4000);
    return () => {
      clearInterval(interval);
      cancelled = true;
    };
  }, [slug, hasGenerating, path, requestKey]);

  return {
    posts,
    loading: Boolean(slug) && !isCurrent,
    error: isCurrent ? state.error : '',
    mutate,
  };
}
