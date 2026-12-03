'use client';

import React, { useEffect, useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { isSafeRedirectPath, setAuthSession } from '@/lib/api/authSession';
import styles from './login.module.css';

const IS_DEV = process.env.NODE_ENV === 'development';

function BrandTopHeader() {
  return (
    <header className={styles.brandHeader}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/assinatura-logo.svg"
        alt="Assinatura Design Studio"
        className={styles.brandLogo}
        width={120}
        height={34}
      />
    </header>
  );
}

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get('redirect') || searchParams.get('next');
  const isManual = searchParams.get('manual') === '1';
  const queryError = searchParams.get('error') || '';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [devAutoLogging, setDevAutoLogging] = useState(() => IS_DEV && !isManual && !queryError);
  const [error, setError] = useState(queryError);

  useEffect(() => {
    if (!devAutoLogging) return;
    let cancelled = false;
    import('@/lib/api/client')
      .then(({ api }) => api.post<{ token: string }>('/auth/dev-login', {}, { requireAuth: false }))
      .then(({ token }) => {
        if (cancelled) return;
        setAuthSession(token);
        if (isSafeRedirectPath(redirectTo) && !redirectTo.includes('\\')) {
          router.replace(redirectTo);
        } else {
          router.replace('/');
        }
      })
      .catch(() => {
        if (!cancelled) setDevAutoLogging(false);
      });
    return () => {
      cancelled = true;
    };
  }, [devAutoLogging, redirectTo, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!email || !password) {
      setError('Preencha todos os campos.');
      return;
    }

    setLoading(true);

    try {
      const { api } = await import('@/lib/api/client');

      const response = await api.post<{ token: string }>('/auth/login', {
        email,
        password,
      }, { requireAuth: false });

      const { token } = response;
      setAuthSession(token);

      // Só caminho do próprio app: "//host" e a barra invertida viram URL de outro site (open redirect).
      if (isSafeRedirectPath(redirectTo) && !redirectTo.includes('\\')) {
        router.push(redirectTo);
      } else {
        router.push('/');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Falha ao autenticar.';
      setError(message || 'Falha ao autenticar.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleLogin = () => {
    const apiBase = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api';
    const redirectParam = redirectTo ? `?redirect=${encodeURIComponent(redirectTo)}` : '';
    window.location.href = `${apiBase}/auth/google/login${redirectParam}`;
  };

  if (devAutoLogging) {
    return (
      <div className={styles.authShell}>
        <BrandTopHeader />
        <main className={styles.authMain}>
          <div className={styles.authContainer}>
            <p className={styles.statusText}>Entrando como Root Dev…</p>
          </div>
        </main>
      </div>
    );
  }

  const formReady = email.trim().length > 0 && password.length > 0;

  return (
    <div className={styles.authShell}>
      <BrandTopHeader />

      <main className={styles.authMain}>
        <div className={styles.authContainer}>
          <h1 className={styles.heading}>Bem-vindo de volta</h1>

          <div className={styles.oauthStack}>
            <button type="button" onClick={handleGoogleLogin} className={styles.oauthBtn}>
              <span className={styles.oauthIcon} aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              </span>
              <span>Entrar com o Google</span>
            </button>
          </div>

          <div className={styles.hairline} role="separator" />

          <form onSubmit={handleSubmit} className={styles.loginForm}>
            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor="login-email" className={styles.fieldLabel}>
                  E-mail
                </label>
              </div>
              <input
                id="login-email"
                type="text"
                inputMode="email"
                autoComplete="username"
                autoCapitalize="none"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={styles.fieldInput}
              />
            </div>

            <div className={styles.field}>
              <div className={styles.labelRow}>
                <label htmlFor="login-password" className={styles.fieldLabel}>
                  Senha
                </label>
              </div>
              <div className={styles.passwordWrap}>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={styles.fieldInputPassword}
                />
                <button
                  type="button"
                  className={styles.eyeBtn}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className={[styles.submitBtn, formReady ? styles.submitBtnReady : ''].filter(Boolean).join(' ')}
            >
              {loading && <Loader2 size={16} className={styles.spin} />}
              <span>{loading ? 'Entrando…' : 'Entrar'}</span>
            </button>
          </form>

          <p className={styles.footerText}>
            Ainda não tem conta?{' '}
            <Link
              href={redirectTo ? `/register?redirect=${encodeURIComponent(redirectTo)}` : '/register'}
              className={styles.footerLink}
            >
              Cadastre-se
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className={styles.authShell}>
          <BrandTopHeader />
          <main className={styles.authMain}>
            <div className={styles.authContainer}>
              <p className={styles.statusText}>Carregando...</p>
            </div>
          </main>
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
