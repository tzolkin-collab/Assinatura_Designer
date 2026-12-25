import type { Request } from 'express';
import { config } from '../config.js';

/** Parses comma-separated CORS_ORIGIN env value into trimmed non-empty origins. */
export function getCorsOrigins(): string[] {
  return config.corsOrigin.split(',').map((s) => s.trim()).filter(Boolean);
}

/** Primary frontend URL used for OAuth redirects and callback links. */
export function getFrontendUrl(): string {
  return getCorsOrigins()[0] || 'http://localhost:3000';
}

/** Resolves the public origin (scheme + host) of the incoming Express request. */
export function getRequestOrigin(req: Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || 'localhost';
  return `${proto}://${host}`;
}

/** Resolves an OAuth callback redirect URI, preferring an explicit env override. */
export function buildRedirectUri(req: Request, fallbackPath: string, overrideUrl?: string): string {
  if (overrideUrl) return overrideUrl;
  return `${getRequestOrigin(req)}${fallbackPath}`;
}
