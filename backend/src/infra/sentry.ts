import { randomUUID } from 'crypto';
import { config } from '../config.js';
import { logger } from './logger.js';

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
    const envelopeUrl = `${url.protocol}//${url.host}${basePath}/api/${projectId}/envelope/`;
    return { envelopeUrl, publicKey };
  } catch {
    return null;
  }
}

interface SentryFrame {
  filename: string;
  function?: string;
  lineno?: number;
  colno?: number;
}

function parseStackFrames(stack?: string): SentryFrame[] {
  if (!stack) return [];
  const frames: SentryFrame[] = [];
  for (const rawLine of stack.split('\n').slice(1)) {
    const line = rawLine.trim();
    const matchWithFn = line.match(/^at\s+(.+?)\s+\((.+):(\d+):(\d+)\)$/);
    if (matchWithFn) {
      frames.push({
        function: matchWithFn[1],
        filename: matchWithFn[2]!,
        lineno: Number(matchWithFn[3]),
        colno: Number(matchWithFn[4]),
      });
      continue;
    }
    const matchAnon = line.match(/^at\s+(.+):(\d+):(\d+)$/);
    if (matchAnon) {
      frames.push({
        filename: matchAnon[1]!,
        lineno: Number(matchAnon[2]),
        colno: Number(matchAnon[3]),
      });
    }
  }
  return frames.reverse();
}

export async function captureException(
  err: unknown,
  context: Record<string, unknown> = {},
): Promise<boolean> {
  const parsed = parseSentryDsn(config.sentryDsn);
  if (!parsed) return false;

  const errorObj = err instanceof Error ? err : new Error(typeof err === 'string' ? err : 'Unknown error');
  const eventId = randomUUID().replace(/-/g, '');
  const sentAt = new Date().toISOString();

  const header = JSON.stringify({
    event_id: eventId,
    sent_at: sentAt,
    dsn: config.sentryDsn,
  });
  const itemHeader = JSON.stringify({ type: 'event' });
  const frames = parseStackFrames(errorObj.stack);
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'node',
    level: 'error',
    environment: config.sentryEnvironment,
    ...(config.sentryRelease ? { release: config.sentryRelease } : {}),
    exception: {
      values: [
        {
          type: errorObj.name || 'Error',
          value: errorObj.message,
          ...(frames.length > 0 ? { stacktrace: { frames } } : {}),
        },
      ],
    },
    extra: context,
  });

  const body = `${header}\n${itemHeader}\n${payload}\n`;

  try {
    const res = await fetch(parsed.envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=assinatura-designer/1.0`,
      },
      body,
      signal: AbortSignal.timeout(3_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const installedServices = new Set<string>();

export function installProcessErrorHandlers(service: 'api' | 'worker'): void {
  if (installedServices.has(service)) return;
  installedServices.add(service);

  process.on('unhandledRejection', (reason) => {
    const message = reason instanceof Error ? reason.message : String(reason);
    const stack = reason instanceof Error ? reason.stack : undefined;
    logger.error('Unhandled rejection capturada', { service, error: message, stack });
    void captureException(reason, { service, hook: 'unhandledRejection' });
  });

  process.on('uncaughtException', (err) => {
    logger.error('Uncaught exception capturada', { service, error: err.message, stack: err.stack });
    void captureException(err, { service, hook: 'uncaughtException' });
  });
}
