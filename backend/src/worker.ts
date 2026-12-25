// Entrypoint standalone do worker de geração. Use quando quiser escalar workers
// independentemente da API: na API defina RUN_WORKER_IN_PROCESS=false e rode
// `node dist/worker.js` em um ou mais processos/containers separados.
//
// O worker precisa do client Redis compartilhado (o pipeline lê/escreve sessões
// por ele) além das conexões próprias do BullMQ.

import { config, redisEndpointForLogs, validateConfig } from './config.js';
import { redis } from './infra/redis.js';
import { initEventBus, closeEventBus } from './infra/eventBus.js';
import { startPipelineWorker, startCanvaExportWorker, startDeckExportWorker, startAssetCaptureWorker, closeQueue } from './infra/queue.js';
import { closeSvgSanitizePool } from './media/svgSanitize.js';
import { closeBrowser } from './export/htmlRaster.js';
import { closePrisma } from './infra/prisma.js';
import { logger } from './infra/logger.js';
import { installProcessErrorHandlers } from './infra/sentry.js';

const start = async () => {
  installProcessErrorHandlers('worker');
  validateConfig();

  try {
    await redis.connect();
  } catch (err) {
    logger.error('Falha ao conectar no Redis na inicialização do worker', {
      redis: redisEndpointForLogs(),
      error: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }

  logger.info('Assinatura Worker inicializando', {
    environment: config.nodeEnv,
    redis: redisEndpointForLogs(),
  });

  // O worker precisa do EventBus publisher para que chamadas como
  // ws.progress(sessionId, ...) cheguem ao processo da API via Redis Pub/Sub.
  await initEventBus();
  logger.info('EventBus publisher inicializado');
  startPipelineWorker();
  startCanvaExportWorker();
  startDeckExportWorker();
  startAssetCaptureWorker();
  logger.info('Assinatura Worker aguardando jobs');

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('Shutdown do worker iniciado', { signal });
    setTimeout(() => {
      logger.error('Timeout no shutdown do worker (15s) — forçando saída');
      process.exit(1);
    }, 15_000).unref();

    try { await closeQueue(); } catch (err) { logger.error('[Worker] closeQueue', { error: err instanceof Error ? err.message : String(err) }); }
    try { await closeBrowser(); } catch (err) { logger.error('[Worker] closeBrowser', { error: err instanceof Error ? err.message : String(err) }); }
    try { await closeEventBus(); } catch { /* já desconectado */ }
    try { await closeSvgSanitizePool(); } catch (err) { logger.error('[Worker] closeSvgSanitizePool', { error: err instanceof Error ? err.message : String(err) }); }
    try { await redis.quit(); } catch { /* já desconectado */ }
    try { await closePrisma(); } catch (err) { logger.error('[Worker] closePrisma', { error: err instanceof Error ? err.message : String(err) }); }
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
};

start();
