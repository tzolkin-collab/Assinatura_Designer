import { isAbortError } from './api/client';

export interface ParsedSentryDsn {
  envelopeUrl: string;
  publicKey: string;
}

export function parseSentryDsn(dsn: string): ParsedSentryDsn | null {
  const trimmed = dsn.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const publicKey = url.username;
    const projectId = url.pathname.replace(/^\/+/, '').split('/').pop();
    if (!publicKey || !projectId || !url.host) return null;
    const basePath = url.pathname.replace(/\/+$/, '').split('/').slice(0, -1).join('/');
    return {
      envelopeUrl: `${url.protocol}//${url.host}${basePath}/api/${projectId}/envelope/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

export async function captureException(
  err: unknown,
  context: Record<string, unknown> = {},
): Promise<boolean> {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN || '';
  const parsed = parseSentryDsn(dsn);
  if (!parsed) return false;

  const errorObj = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown frontend error');
  const eventId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : Math.random().toString(16).slice(2).padEnd(32, '0').slice(0, 32);

  const header = JSON.stringify({
    event_id: eventId,
    sent_at: new Date().toISOString(),
    dsn,
  });
  const itemHeader = JSON.stringify({ type: 'event' });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'javascript',
    level: 'error',
    environment: process.env.NODE_ENV || 'development',
    exception: {
      values: [
        {
          type: errorObj.name || 'Error',
          value: errorObj.message,
        },
      ],
    },
    extra: context,
  });

  try {
    const res = await fetch(parsed.envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=assinatura-frontend/1.0`,
      },
      body: `${header}\n${itemHeader}\n${payload}\n`,
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function installGlobalErrorHandlers(): () => void {
  if (typeof window === 'undefined') return () => {};

  const onError = (event: ErrorEvent) => {
    void captureException(event.error ?? event.message, {
      hook: 'window.error',
      filename: event.filename,
      lineno: event.lineno,
    });
  };

  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    if (isAbortError(event.reason)) return;
    void captureException(event.reason, { hook: 'window.unhandledrejection' });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onUnhandledRejection);

  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onUnhandledRejection);
  };
}
