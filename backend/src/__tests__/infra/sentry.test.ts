import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockConfig = vi.hoisted(() => ({
  sentryDsn: '',
  sentryEnvironment: 'test',
  sentryRelease: 'v1.0.0',
}));

vi.mock('../../config.js', () => ({
  config: mockConfig,
}));

vi.mock('../../infra/logger.js', () => ({
  logger: {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import { parseSentryDsn, captureException } from '../../infra/sentry.js';

describe('sentry client', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mockConfig.sentryDsn = '';
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('parseSentryDsn extrai URL de envelope e chave pública', () => {
    expect(parseSentryDsn('https://abc123@o123.ingest.sentry.io/456789')).toEqual({
      envelopeUrl: 'https://o123.ingest.sentry.io/api/456789/envelope/',
      publicKey: 'abc123',
    });
    expect(parseSentryDsn('')).toBeNull();
    expect(parseSentryDsn('not-a-url')).toBeNull();
  });

  it('captureException não dispara fetch quando SENTRY_DSN está vazio', async () => {
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const sent = await captureException(new Error('boom'));
    expect(sent).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('captureException envia envelope v7 quando SENTRY_DSN está configurado', async () => {
    mockConfig.sentryDsn = 'https://pub999@o42.ingest.us.sentry.io/1001';
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true });
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const sent = await captureException(new Error('falha controlada'), { statusCode: 500 });

    expect(sent).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://o42.ingest.us.sentry.io/api/1001/envelope/');
    expect((init as RequestInit).method).toBe('POST');
    expect(String((init as RequestInit).body)).toContain('falha controlada');
  });

  it('captureException engole falhas de rede sem lançar exceção', async () => {
    mockConfig.sentryDsn = 'https://pub999@o42.ingest.us.sentry.io/1001';
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('network down')) as unknown as typeof fetch;

    const sent = await captureException(new Error('boom'));
    expect(sent).toBe(false);
  });
});
