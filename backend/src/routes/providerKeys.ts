import { Router, Request, Response, NextFunction } from 'express';
import type { AuthRequest } from '../middleware/auth.js';
import { createError } from '../middleware/errorHandler.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { isProviderId, listProviderKeys, removeProviderKey, saveProviderKey } from '../integrations/providerKeys.js';

// Chaves próprias do designer (ElevenLabs, Higgsfield). Tudo aqui é do usuário logado: não existe
// rota para ler ou mexer na chave de outra pessoa, nem rota que devolva a chave.
export const providerKeysRouter = Router();

function previewBlocked(req: Request): boolean {
  // Sessão de navegador de um agente é só leitura: não cadastra nem apaga chave.
  return Boolean((req as AuthRequest).preview);
}

// GET /api/integrations/keys
providerKeysRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { userId } = (req as AuthRequest).user!;
    res.json({ data: await listProviderKeys(userId) });
  } catch (error) {
    next(error);
  }
});

// PUT /api/integrations/keys/:provider  { key }
providerKeysRouter.put(
  '/:provider',
  rateLimit({ windowSec: 600, max: 10, keyPrefix: 'provider-key', keyBy: 'user' }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (previewBlocked(req)) throw createError(403, 'Esta sessão é só de leitura.');
      const { userId } = (req as AuthRequest).user!;
      const provider = String(req.params.provider);
      if (!isProviderId(provider)) throw createError(404, 'Serviço desconhecido.');
      const status = await saveProviderKey(userId, provider, (req.body as { key?: unknown } | undefined)?.key);
      res.json({ data: status });
    } catch (error) {
      next(error);
    }
  },
);

// DELETE /api/integrations/keys/:provider
providerKeysRouter.delete('/:provider', async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (previewBlocked(req)) throw createError(403, 'Esta sessão é só de leitura.');
    const { userId } = (req as AuthRequest).user!;
    const provider = String(req.params.provider);
    if (!isProviderId(provider)) throw createError(404, 'Serviço desconhecido.');
    await removeProviderKey(userId, provider);
    res.json({ data: { provider, connected: false } });
  } catch (error) {
    next(error);
  }
});
