import http from 'http';
import { app } from './app.js';
import { config, redisEndpointForLogs, validateConfig } from './config.js';
import { redis } from './infra/redis.js';
import { initWebSocket } from './infra/websocket.js';
import { startPipelineWorker, startCanvaExportWorker, startDeckExportWorker, startAssetCaptureWorker, closeQueue } from './infra/queue.js';
import { closeEventBus } from './infra/eventBus.js';
import { ensureInternalTeamMemberships } from './auth/internalTeam.js';
import { closeSvgSanitizePool } from './media/svgSanitize.js';
import { closeBrowser } from './export/htmlRaster.js';
import { closePrisma } from './infra/prisma.js';
import { logger } from './infra/logger.js';
import { installProcessErrorHandlers } from './infra/sentry.js';

const start = async () => {
  installProcessErrorHandlers('api');

  // Valida segredos/env obrigatórios antes de tudo — aborta em produção se faltar.
  validateConfig();

  // Connect Redis — fail fast with a helpful message
  try {
    await redis.connect();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error('Falha ao conectar no Redis na inicialização', {
      redis: redisEndpointForLogs(),
      error: msg,
    });
    process.exit(1);
  }

  logger.info('Assinatura API inicializando', {
    environment: config.nodeEnv,
    corsOrigin: config.corsOrigin,
    redis: redisEndpointForLogs(),
  });

  const server = http.createServer(app);
  await initWebSocket(server);

  // Só faz algo com INTERNAL_TEAM_AUTO_MEMBERSHIP=true (toda conta em todo projeto). O padrão é
  // projeto privado: nada é criado nem tirado aqui.
  ensureInternalTeamMemberships().catch((err) =>
    logger.error('Sincronização de equipe interna falhou', {
      error: (err as Error).message,
    }),
  );

  // Processa a fila de geração no mesmo processo (deploy simples). Para escalar,
  // desligue com RUN_WORKER_IN_PROCESS=false na API e rode `node dist/worker.js`.
  if (config.runWorkerInProcess) {
    startPipelineWorker();
    startCanvaExportWorker();
    startDeckExportWorker();
    startAssetCaptureWorker();
  }

  server.listen(config.port, () => {
    logger.info('Assinatura API pronta', {
      port: config.port,
      wsPath: '/ws',
    });
  });

  // Shutdown limpo unificado: fecha servidor, workers, Puppeteer, pools e banco.
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutdown iniciado', { signal });
    setTimeout(() => {
      logger.error('Timeout no shutdown (15s) — forçando saída');
      process.exit(1);
    }, 15_000).unref();

    server.close();
    try { await closeQueue(); } catch (err) { logger.error('[Server] closeQueue', { error: err instanceof Error ? err.message : String(err) }); }
    try { await closeBrowser(); } catch (err) { logger.error('[Server] closeBrowser', { error: err instanceof Error ? err.message : String(err) }); }
    try { await closeEventBus(); } catch { /* já desconectado */ }
    try { await closeSvgSanitizePool(); } catch (err) { logger.error('[Server] closeSvgSanitizePool', { error: err instanceof Error ? err.message : String(err) }); }
    try { await redis.quit(); } catch { /* já desconectado */ }
    try { await closePrisma(); } catch (err) { logger.error('[Server] closePrisma', { error: err instanceof Error ? err.message : String(err) }); }
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
};

start();
