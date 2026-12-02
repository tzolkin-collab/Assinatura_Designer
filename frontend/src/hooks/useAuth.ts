import { useCallback, useEffect, useState, type SetStateAction } from 'react';
import type { User } from '@/types';
import { api } from '@/lib/api/client';
import { clearAuthSession, getAuthToken } from '@/lib/api/authSession';

export function useAuth() {
  const [user, setUserState] = useState<User | null>(null);
  const [resolved, setResolved] = useState(false);

  const setUser = useCallback((next: SetStateAction<User | null>) => {
    setUserState(next);
    setResolved(true);
  }, []);

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      Promise.resolve().then(() => setResolved(true));
      return;
    }

    let cancelled = false;
    api
      .get<User>('/auth/me')
      .then((u) => {
        if (!cancelled) {
          setUserState(u);
          setResolved(true);
        }
      })
      .catch(() => {
        if (cancelled) return;
        clearAuthSession();
        setUserState(null);
        setResolved(true);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return { user, loading: !resolved, setUser };
}
