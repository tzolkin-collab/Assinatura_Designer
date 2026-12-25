import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { parseSentryDsn, captureException } from '../lib/sentry';

describe('frontend sentry client', () => {
  const originalFetch = globalThis.fetch;
  const originalDsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_SENTRY_DSN;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalDsn !== undefined) {
      process.env.NEXT_PUBLIC_SENTRY_DSN = originalDsn;
    } else {
      delete process.env.NEXT_PUBLIC_SENTRY_DSN;
    }
  });

  it('parses valid Sentry DSN into envelope endpoint', () => {
    expect(parseSentryDsn('https://abc@o1.ingest.sentry.io/99')).toEqual({
      envelopeUrl: 'https://o1.ingest.sentry.io/api/99/envelope/',
      publicKey: 'abc',
    });
    expect(parseSentryDsn('')).toBeNull();
  });

  it('does nothing when NEXT_PUBLIC_SENTRY_DSN is unset', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const sent = await captureException(new Error('ui crash'));
    expect(sent).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sends an envelope when NEXT_PUBLIC_SENTRY_DSN is configured', async () => {
    process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://frontkey@o1.ingest.sentry.io/55';
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const sent = await captureException(new Error('render error'), { route: '/fabrica' });
    expect(sent).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://o1.ingest.sentry.io/api/55/envelope/');
  });
});
