import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config.js';
import { getCorsOrigins } from './infra/url.js';
import { errorHandler } from './middleware/errorHandler.js';
import { requestContext } from './middleware/requestContext.js';
import { requireAuth } from './middleware/auth.js';
import { healthRouter } from './routes/health.js';
import { brandsRouter } from './routes/brands.js';
import { settingsRouter } from './routes/settings.js';
import { authRouter } from './routes/auth.js';
import { aiRouter } from './routes/ai.js';
import { postsRouter } from './routes/posts.js';
import { foldersRouter } from './routes/folders.js';
import { canvaRouter, canvaPublicRouter } from './routes/canva.js';
import { uploadRouter } from './routes/upload.js';
import { fabricaRouter } from './routes/fabrica.js';
import { asanaRouter, asanaPublicRouter } from './routes/asana.js';
import { googleRouter, googlePublicRouter } from './routes/google.js';
import { teamRouter } from './routes/team.js';
import { assetsRouter } from './routes/assets.js';
import { notificationsRouter } from './routes/notifications.js';
import { providerKeysRouter } from './routes/providerKeys.js';
import { memoryRouter } from './routes/memory.js';
import { publicPresentationsRouter } from './routes/publicPresentations.js';
import { mountMcp } from './mcp/index.js';
import { publicFontsRouter } from './routes/publicFonts.js';

const app = express();

// Desabilita ETags em rotas de API para evitar respostas 304 sem corpo em requisições dinâmicas
app.disable('etag');

// Confia em 1 hop de reverse proxy (Vercel/Render/etc.) para que `req.ip`
// reflita o cliente real — necessário para o rate limiting por IP.
app.set('trust proxy', 1);

// ── Global Middleware ──
// Cabeçalhos de segurança. Isto é uma API JSON: não serve HTML, então a CSP padrão
// do helmet (que existe para páginas) não tem o que proteger e só atrapalha se algum
// dia servirmos assets. O resto (HSTS, noSniff, frameguard, sem X-Powered-By) vale.
app.use(
  helmet({
    contentSecurityPolicy: false,
    // A API e o frontend vivem em origens diferentes; a política padrão `same-origin`
    // bloquearia respostas legítimas para o app.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }),
);
// Em dev, reflete qualquer origem: o Next expõe a mesma app em localhost E no IP
// da rede (ex.: 192.168.x.x:3000) — com origem fixa, abrir pelo IP fazia TODO
// fetch (login incluso) morrer com "Failed to fetch" sem pista nenhuma.
// Em produção, lista estrita (CORS_ORIGIN aceita várias, separadas por vírgula).
const corsOrigins = getCorsOrigins();
const apiCors = cors({ origin: config.isDev ? true : corsOrigins, credentials: true });
// Conector MCP (ChatGPT) — desligado por padrão (MCP_ENABLED). Fica ANTES do cors/json
// globais de propósito: as rotas OAuth/MCP têm CORS e limite de corpo próprios (ver mcp/routes.ts).
mountMcp(app, { apiCors });
const LARGE_JSON_PREFIXES = ['/api/posts', '/api/ai', '/api/upload', '/api/fabrica', '/api/asana', '/api/google'];

export function isLargeJsonRoute(reqPath: string): boolean {
  if (LARGE_JSON_PREFIXES.some((prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`))) {
    return true;
  }
  if (reqPath === '/api/brands' || reqPath.startsWith('/api/brands/')) {
    if (/^\/api\/brands\/[^/]+\/(members|memory)(?:\/|$)/.test(reqPath)) {
      return false;
    }
    return true;
  }
  return false;
}

const json2mb = express.json({ limit: '2mb' });
const json25mb = express.json({ limit: '25mb' });

app.use(apiCors);
app.use((req, res, next) => (isLargeJsonRoute(req.path) ? json25mb : json2mb)(req, res, next));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(requestContext);

// ── Routes ──
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/brands', requireAuth, brandsRouter);
app.use('/api/settings', requireAuth, settingsRouter);
app.use('/api/ai', requireAuth, aiRouter);
app.use('/api/posts', requireAuth, postsRouter);
app.use('/api/folders', requireAuth, foldersRouter);
app.use('/api/upload', requireAuth, uploadRouter);
app.use('/api/fabrica', requireAuth, fabricaRouter);
app.use('/api/asana', asanaPublicRouter);
app.use('/api/asana', requireAuth, asanaRouter);
app.use('/api/google', googlePublicRouter);
app.use('/api/google', requireAuth, googleRouter);
app.use('/api/brands/:brandId/members', requireAuth, teamRouter);
app.use('/api/brands/:brandId/assets', requireAuth, assetsRouter);
app.use('/api/brands/:slug/memory', requireAuth, memoryRouter);
app.use('/api/notifications', requireAuth, notificationsRouter);
app.use('/api/integrations/keys', requireAuth, providerKeysRouter);
// Apresentação hospedada (Fase 5): página pública, sem sessão nossa — quem acessa
// é o visitante do link, não um usuário logado.
app.use('/api/public/presentations', publicPresentationsRouter);
// Arquivo de fonte própria da marca, com CORS, para o @font-face do preview no navegador.
app.use('/api/public/fonts', publicFontsRouter);

// ── Canva Routes ──
// O callback é público (redirect de browser vindo do Canva, sem header nosso) e
// precisa vir antes do mount autenticado para não esbarrar no requireAuth.
// Tem que ser `use` e não `get`: só o `use` descasca o prefixo do mount, e sem isso
// o router recebia o path inteiro, não casava com nada e caía no 401 abaixo.
app.use('/api/canva', canvaPublicRouter);
// All other Canva routes require auth
app.use('/api/canva', requireAuth, canvaRouter);

// ── Error Handler (must be last) ──
app.use(errorHandler);

export { app };
