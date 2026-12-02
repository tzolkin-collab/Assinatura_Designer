import { createError } from '../middleware/errorHandler.js';
import { encryptToken, tryDecryptToken } from '../infra/tokenCrypto.js';
import { isTokenExpiringSoon, refreshOAuthToken } from './connectorOAuth.js';
import { logger } from '../infra/logger.js';

export interface OAuthTokenRefreshOptions {
  providerName: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  encryptedAccessToken: string | null | undefined;
  encryptedRefreshToken: string | null | undefined;
  tokenExpiry: Date | null | undefined;
  missingAccessMessage: string;
  missingRefreshMessage?: string;
  refreshFailedMessage?: string;
  /** If true, returns the existing access token if refresh fails (Asana behavior). */
  fallbackToExistingOnRefreshFailure?: boolean;
  onPersistTokens: (tokens: {
    encryptedAccessToken: string;
    encryptedRefreshToken?: string;
    tokenExpiry: Date;
  }) => Promise<void>;
}

/**
 * Shared decrypt -> expiry check -> refresh -> re-encrypt -> persist helper for OAuth connectors.
 */
export async function resolveValidOAuthToken(opts: OAuthTokenRefreshOptions): Promise<string> {
  const accessToken = tryDecryptToken(opts.encryptedAccessToken);
  if (!accessToken) {
    throw createError(403, opts.missingAccessMessage);
  }

  if (!isTokenExpiringSoon(opts.tokenExpiry)) {
    return accessToken;
  }

  const refreshToken = tryDecryptToken(opts.encryptedRefreshToken);
  if (!refreshToken) {
    if (opts.fallbackToExistingOnRefreshFailure) return accessToken;
    throw createError(401, opts.missingRefreshMessage ?? `Refresh token do ${opts.providerName} ausente.`);
  }

  try {
    const tokens = await refreshOAuthToken(opts.tokenUrl, {
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      refresh_token: refreshToken,
    });

    await opts.onPersistTokens({
      encryptedAccessToken: encryptToken(tokens.access_token),
      ...(tokens.refresh_token ? { encryptedRefreshToken: encryptToken(tokens.refresh_token) } : {}),
      tokenExpiry: new Date(Date.now() + tokens.expires_in * 1000),
    });

    return tokens.access_token;
  } catch (err) {
    logger.error('Token refresh falhou', {
      provider: opts.providerName,
      error: err instanceof Error ? err.message : String(err),
    });
    if (opts.fallbackToExistingOnRefreshFailure) return accessToken;
    throw createError(401, opts.refreshFailedMessage ?? `Falha ao renovar token do ${opts.providerName}.`);
  }
}
