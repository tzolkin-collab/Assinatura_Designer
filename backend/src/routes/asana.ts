import { Router, Response, NextFunction } from 'express';
import { config } from '../config.js';
import prisma from '../infra/prisma.js';
import { getFrontendUrl } from '../infra/url.js';
import { createError } from '../middleware/errorHandler.js';
import type { AuthRequest } from '../middleware/auth.js';
import { generateOAuthState, isStateFresh, exchangeAuthorizationCode } from '../integrations/connectorOAuth.js';
import { resolveValidOAuthToken } from '../integrations/oauthTokens.js';
import { encryptToken } from '../infra/tokenCrypto.js';
import { readResponseBufferWithLimit } from '../infra/http.js';
import { logger } from '../infra/logger.js';

export const asanaRouter = Router();
export const asanaPublicRouter = Router();

const ASANA_TOKEN_URL = 'https://app.asana.com/-/oauth_token';

// ── GET /api/asana/auth-url ──
asanaRouter.get('/auth-url', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!config.asanaClientId || !config.asanaClientSecret) {
      throw createError(500, 'Asana API credentials are not configured');
    }

    const userId = req.user?.userId;
    if (!userId) throw createError(401, 'Não autenticado');

    // Nonce guardado no usuário e conferido no callback — em vez do `userId` cru
    // como state antigo, que qualquer request podia forjar (ver connectorOAuth.ts).
    const state = generateOAuthState();
    await prisma.user.update({
      where: { id: userId },
      data: { asanaOauthState: state, asanaOauthStateAt: new Date() },
    });

    const params = new URLSearchParams({
      client_id: config.asanaClientId,
      redirect_uri: config.asanaRedirectUri,
      response_type: 'code',
      state,
    });

    const url = `https://app.asana.com/-/oauth_authorize?${params.toString()}`;
    res.json({ data: { url } });
  } catch (error) {
    next(error);
  }
});

// ── GET /api/asana/callback ──
asanaPublicRouter.get('/callback', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { code, state, error } = req.query as { code?: string; state?: string; error?: string };

    if (error) {
      throw createError(400, `Asana OAuth error: ${error}`);
    }
    if (!code || !state) {
      throw createError(400, 'Code and state are required');
    }

    // Acha o usuário pelo state que geramos no auth-url (não mais um userId cru).
    const user = await prisma.user.findFirst({ where: { asanaOauthState: state } });
    if (!user) {
      throw createError(400, 'Invalid or expired OAuth state. Please restart the connection process.');
    }
    if (!isStateFresh(user.asanaOauthStateAt)) {
      throw createError(400, 'OAuth state expired. Please restart the connection process.');
    }

    const tokens = await exchangeAuthorizationCode(ASANA_TOKEN_URL, {
      grant_type: 'authorization_code',
      client_id: config.asanaClientId,
      client_secret: config.asanaClientSecret,
      redirect_uri: config.asanaRedirectUri,
      code,
    });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        asanaToken: encryptToken(tokens.access_token),
        asanaRefreshToken: tokens.refresh_token ? encryptToken(tokens.refresh_token) : undefined,
        asanaTokenExpiry: new Date(Date.now() + tokens.expires_in * 1000),
        asanaOauthState: null,
        asanaOauthStateAt: null,
      },
    });

    // Redirect back to the brand's integrations settings page
    res.redirect(`${getFrontendUrl()}/configuracoes/integracoes?connected=asana`);
  } catch (error) {
    next(error);
  }
});

const ASANA_API_BASE = 'https://app.asana.com/api/1.0';

/** Devolve um access_token válido, renovando via refresh_token se estiver perto de expirar. */
async function getAsanaToken(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { asanaToken: true, asanaRefreshToken: true, asanaTokenExpiry: true },
  });

  return resolveValidOAuthToken({
    providerName: 'Asana',
    tokenUrl: ASANA_TOKEN_URL,
    clientId: config.asanaClientId,
    clientSecret: config.asanaClientSecret,
    encryptedAccessToken: user?.asanaToken,
    encryptedRefreshToken: user?.asanaRefreshToken,
    tokenExpiry: user?.asanaTokenExpiry,
    missingAccessMessage: 'Asana não configurado para este usuário',
    fallbackToExistingOnRefreshFailure: true,
    onPersistTokens: async ({ encryptedAccessToken, encryptedRefreshToken, tokenExpiry }) => {
      await prisma.user.update({
        where: { id: userId },
        data: {
          asanaToken: encryptedAccessToken,
          ...(encryptedRefreshToken ? { asanaRefreshToken: encryptedRefreshToken } : {}),
          asanaTokenExpiry: tokenExpiry,
        },
      });
    },
  });
}

async function asanaFetch<T = unknown>(token: string, path: string): Promise<T> {
  const res = await fetch(`${ASANA_API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (res.status === 401) throw createError(401, 'Token do Asana inválido ou expirado');
    throw createError(502, `Falha ao consultar o Asana (${res.status}): ${text.slice(0, 200)}`);
  }
  return res.json() as Promise<T>;
}

// ── GET /api/asana/status — verifica se token está configurado ────────────────

asanaRouter.get('/status', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;
    if (!userId) throw createError(401, 'Não autenticado');
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { asanaToken: true } });
    res.json({ connected: !!user?.asanaToken });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/asana/projects ───────────────────────────────────────────────────

asanaRouter.get('/projects', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;
    if (!userId) throw createError(401, 'Não autenticado');
    const token = await getAsanaToken(userId);

    const me = await asanaFetch<{ data?: { workspaces?: { gid: string }[] } }>(token, '/users/me?opt_fields=workspaces');
    const workspaces = me.data?.workspaces ?? [];

    const allProjects: unknown[] = [];
    for (const ws of workspaces) {
      const r = await asanaFetch<{ data?: unknown[] }>(
        token,
        `/workspaces/${encodeURIComponent(ws.gid)}/projects?limit=50&archived=false&opt_fields=name`,
      );
      allProjects.push(...(r.data ?? []));
    }

    res.json({ data: allProjects });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/asana/projects/:projectId/tasks ──────────────────────────────────

asanaRouter.get('/projects/:projectId/tasks', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;
    if (!userId) throw createError(401, 'Não autenticado');
    const token = await getAsanaToken(userId);

    const projectId = req.params.projectId as string;
    const opts = 'limit=100&opt_fields=name,completed,due_on,assignee.name,notes,permalink_url';
    const result = await asanaFetch<{ data?: unknown[] }>(
      token,
      `/projects/${encodeURIComponent(projectId)}/tasks?${opts}`,
    );

    res.json({ data: result.data ?? [] });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/asana/tasks/:taskGid/attachments ──
asanaRouter.get('/tasks/:taskGid/attachments', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user?.userId;
    if (!userId) throw createError(401, 'Não autenticado');
    const token = await getAsanaToken(userId);
    const taskGid = req.params.taskGid as string;

    const result = await asanaFetch<{
      data?: Array<{ gid: string; name: string; mime_type?: string; download_url?: string }>
    }>(token, `/tasks/${encodeURIComponent(taskGid)}/attachments?opt_fields=name,mime_type,download_url`);

    const attachments = result.data ?? [];
    const base64Attachments: Array<{ name: string; mimeType: string; dataBase64: string }> = [];
    const MAX_ASANA_FILE_BYTES = 15 * 1024 * 1024;
    const MAX_ASANA_TOTAL_BYTES = 50 * 1024 * 1024;
    let totalBytes = 0;

    for (const att of attachments) {
      if (!att.download_url || totalBytes >= MAX_ASANA_TOTAL_BYTES) continue;
      const mime = att.mime_type || 'application/octet-stream';
      const isImg = mime.startsWith('image/');
      const isVid = mime.startsWith('video/');

      if (isImg || isVid) {
        try {
          const fileRes = await fetch(att.download_url, { signal: AbortSignal.timeout(20_000) });
          if (fileRes.ok) {
            const buffer = await readResponseBufferWithLimit(
              fileRes,
              Math.min(MAX_ASANA_FILE_BYTES, MAX_ASANA_TOTAL_BYTES - totalBytes),
              `Anexo "${att.name}" do Asana`,
            );
            totalBytes += buffer.length;
            base64Attachments.push({
              name: att.name,
              mimeType: mime,
              dataBase64: buffer.toString('base64'),
            });
          }
        } catch (err) {
          logger.warn('[AsanaSync] Falha ao baixar anexo', {
            attachmentName: att.name,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }
    }

    res.json({ data: base64Attachments });
  } catch (err) {
    next(err);
  }
});


