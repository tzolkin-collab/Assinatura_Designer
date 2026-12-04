// Fila durável de geração de design (BullMQ sobre Redis).
//
// Antes, `runPipeline` era disparado como promise fire-and-forget dentro do
// handler de WebSocket: se o processo reiniciasse no meio, o job evaporava, sem
// retry e competindo com o event loop das requisições. Aqui os jobs vivem no
// Redis, são reprocessados após um crash/restart (jobs "stalled"), têm retry com
// backoff e rodam desacoplados do ciclo de vida da requisição.

import { randomUUID } from 'crypto';
import { Queue, Worker, type Job } from 'bullmq';
import IORedis from 'ioredis';
import prisma from './prisma.js';
import { getSession, getSessionMeta, updateSession } from '../studio/sessionStore.js';
import { config } from '../config.js';
import { ws } from './websocket.js';
import { runPipeline, type PipelineParams } from '../agents/pipeline.js';
import { runCanvaExport, runCanvaPptxExport, type CanvaExportParams } from '../export/canvaExport.js';
import { CanvaSessionExpiredError, getCanvaDesignName } from '../integrations/canvaClient.js';
import { runDeckExport, type DeckExportParams } from '../export/deckExport.js';
import { runAssetCapture, type AssetCaptureParams } from '../media/assetCapture.js';
import { logger } from './logger.js';
import { expirePendingAdvice } from '../studio/advice.js';
import { clearInterrupt } from '../studio/interrupt.js';
import { getAiContext } from '../ai/aiContext.js';
import { createError } from '../middleware/errorHandler.js';
import { NATIVE_AI_MESSAGE, NATIVE_AI_NOT_ACTIVATED, isNativeAiGateOn } from '../ai/nativeAiGate.js';
import { artistChoiceForJob, type ArtistChoice } from '../ai/artistModel.js';

const QUEUE_NAME = 'pipeline';

// BullMQ EXIGE maxRetriesPerRequest: null nas conexões de comandos bloqueantes
// (Worker/QueueEvents). Usamos conexões dedicadas — separadas do client `redis`
// compartilhado (que tem maxRetriesPerRequest: 5).
function makeConnection(): IORedis {
  const conn = new IORedis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
  conn.on('error', (err) => logger.error('Redis da fila com erro', { error: err.message }));
  return conn;
}

export const pipelineQueue = new Queue<PipelineParams>(QUEUE_NAME, {
  prefix: config.bullmqPrefix,
  connection: makeConnection(),
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: 'exponential', delay: 5000 },
    // Retém histórico limitado para inspeção sem encher o Redis.
    removeOnComplete: { count: 100 },
    removeOnFail: { count: 500 },
  },
});

pipelineQueue.on('error', (err) => logger.error('Fila de pipeline com erro', { error: err.message }));

/**
 * Opção de modelo da arte deste job (ai/artistModel.ts). Geração nova usa a opção que a pessoa
 * deixou marcada na janela de ativação, lida no contexto da mensagem como a ativação, e a grava
 * na conversa. Retomada de pausa usa a que a peça já tinha: a capa não sai num modelo e o resto
 * do deck em outro. Falha ao ler ou gravar não impede a geração: vale o que veio na mensagem.
 */
async function resolveArtistChoice(params: PipelineParams): Promise<ArtistChoice | undefined> {
  const resume = params.resumeFromStyleProof === true || params.resumeFromImageApproval === true;
  const asked = params.artistChoice ?? getAiContext().artistChoice;
  try {
    const pinned = resume ? (await getSessionMeta(params.sessionId))?.artistChoice : undefined;
    const choice = artistChoiceForJob({ resume, pinned, asked });
    if (!resume) await updateSession(params.sessionId, { artistChoice: choice ?? null });
    return choice;
  } catch (err) {
    logger.warn('Não foi possível ler ou gravar o modelo da arte da conversa', {
      sessionId: params.sessionId,
      error: (err as Error).message,
    });
    return asked;
  }
}

/**
 * Enfileira uma geração de design. Substitui o antigo `runPipeline(...).catch()`.
 * Retorna assim que o job está persistido no Redis — não espera a geração.
 */
export async function enqueuePipeline(params: PipelineParams): Promise<void> {
  // A identidade do Post nasce AQUI e viaja no job: um retry (crash/restart no
  // meio da geração) reusa o mesmo post em vez de duplicar e deixar zumbi.
  // A ativação da IA nativa é de quem pediu a geração (a mensagem do chat). Ela é lida AQUI, no
  // contexto dessa mensagem, e viaja no job: o worker roda em outro contexto e não a enxergaria.
  // Sem ativação, nada entra na fila: a peça não começa a ser gerada para falhar no meio.
  const nativeAi = params.nativeAi ?? getAiContext().nativeAi === true;
  if (isNativeAiGateOn() && !nativeAi) throw createError(428, NATIVE_AI_MESSAGE, NATIVE_AI_NOT_ACTIVATED);
  const artistChoice = await resolveArtistChoice(params);
  const withPostId: PipelineParams = { ...params, nativeAi, artistChoice, postId: params.postId ?? randomUUID() };
  // Uma geração nova é uma intenção nova: um pedido de "Pausar e enviar" que sobrou
  // da anterior (a flag vive 5 min) cancelaria este job no primeiro limite de lote.
  await clearInterrupt(params.sessionId);
  await pipelineQueue.add('generate', withPostId, {
    // Rastreabilidade nos logs/inspeção; não usado para dedup (regenerações
    // legítimas na mesma sessão precisam poder re-enfileirar). NÃO usar ':' —
    // o BullMQ rejeita custom job id com dois-pontos ("Custom Id cannot contain :").
    jobId: `${params.sessionId}-${Date.now()}`,
  });
}

// ── Fila de export para o Canva ───────────────────────────────────────────────
// Export era feito dentro da requisição HTTP, um slide por request. Aqui vira job:
// a resposta volta na hora com o jobId e o cliente acompanha o progresso.

const EXPORT_QUEUE_NAME = 'canva-export';

export const canvaExportQueue = new Queue<CanvaExportParams>(EXPORT_QUEUE_NAME, {
  prefix: config.bullmqPrefix,
  connection: makeConnection(),
  defaultJobOptions: {
    // Só 1 tentativa: um retry re-renderiza e re-sobe tudo, criando designs
    // duplicados no Canva do usuário. Falhou, o usuário reexporta.
    attempts: 1,
    removeOnComplete: { count: 100, age: 24 * 3600 },
    removeOnFail: { count: 200, age: 24 * 3600 },
  },
});

canvaExportQueue.on('error', (err) => logger.error('Fila de export do Canva com erro', { error: err.message }));

export async function enqueueCanvaExport(params: CanvaExportParams): Promise<string> {
  const job = await canvaExportQueue.add('export', params);
  return job.id!;
}

// ── Fila de export do deck como ARQUIVO (PDF / ZIP de PNGs) ───────────────────
// Mesmo motivo da fila do Canva: um deck de 30 slides são 30 renders no chromium,
// dezenas de segundos. Como request HTTP síncrono isso é timeout na cara do usuário.

const DECK_EXPORT_QUEUE_NAME = 'deck-export';

export const deckExportQueue = new Queue<DeckExportParams>(DECK_EXPORT_QUEUE_NAME, {
  prefix: config.bullmqPrefix,
  connection: makeConnection(),
  defaultJobOptions: {
    // 1 tentativa: um retry re-renderiza o deck inteiro e sobe outro arquivo no R2.
    // Falhou, o usuário clica de novo — mais barato do que duplicar 200 renders.
    attempts: 1,
    removeOnComplete: { count: 100, age: 24 * 3600 },
    removeOnFail: { count: 200, age: 24 * 3600 },
  },
});

deckExportQueue.on('error', (err) => logger.error('Fila de export de deck com erro', { error: err.message }));

export async function enqueueDeckExport(params: DeckExportParams): Promise<string> {
  const job = await deckExportQueue.add('export', params);
  return job.id!;
}

// ── Fila de captura de assets (slides gerados → pool de mídia) ────────────────
// Best-effort e desacoplada da resposta ao usuário: a geração já terminou
// (post READY) quando isto roda. Ninguém espera o resultado, por isso não tem
// endpoint de progresso — só loga e segue.

const ASSET_CAPTURE_QUEUE_NAME = 'asset-capture';

export const assetCaptureQueue = new Queue<AssetCaptureParams>(ASSET_CAPTURE_QUEUE_NAME, {
  prefix: config.bullmqPrefix,
  connection: makeConnection(),
  defaultJobOptions: {
    attempts: 2,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { count: 50, age: 24 * 3600 },
    removeOnFail: { count: 100, age: 24 * 3600 },
  },
});

assetCaptureQueue.on('error', (err) => logger.error('Fila de captura de assets com erro', { error: err.message }));

export async function enqueueAssetCapture(params: AssetCaptureParams): Promise<void> {
  await assetCaptureQueue.add('capture', params);
}

let deckWorker: Worker<DeckExportParams> | null = null;

export function startDeckExportWorker(): Worker<DeckExportParams> {
  if (deckWorker) return deckWorker;

  deckWorker = new Worker<DeckExportParams>(
    DECK_EXPORT_QUEUE_NAME,
    async (job: Job<DeckExportParams>) => {
      return runDeckExport(job.data, async (done, total) => {
        // O progresso vive no job: o editor/fábrica lê por polling, sem depender
        // de sessão de WebSocket (o export também é pedido fora da Fábrica).
        await job.updateProgress({ done, total });
      });
    },
    {
      prefix: config.bullmqPrefix,
      connection: makeConnection(),
      // Cada slide é um render full-res. Concorrência 1 por processo mantém a
      // memória previsível — o gargalo é o chromium, não o IO.
      concurrency: 1,
      lockDuration: 120_000,
    },
  );

  deckWorker.on('failed', (job, err) => {
    logger.error('Job de export de deck falhou', { jobId: job?.id, format: job?.data.format, error: err.message });
  });
  deckWorker.on('error', (err) => logger.error('Worker de export de deck com erro', { error: err.message }));

  logger.info('Worker iniciado', { queue: DECK_EXPORT_QUEUE_NAME, concurrency: 1 });
  return deckWorker;
}

let assetCaptureWorker: Worker<AssetCaptureParams> | null = null;

export function startAssetCaptureWorker(): Worker<AssetCaptureParams> {
  if (assetCaptureWorker) return assetCaptureWorker;

  assetCaptureWorker = new Worker<AssetCaptureParams>(
    ASSET_CAPTURE_QUEUE_NAME,
    async (job: Job<AssetCaptureParams>) => runAssetCapture(job.data),
    {
      prefix: config.bullmqPrefix,
      connection: makeConnection(),
      // Mesmo raciocínio dos outros workers de render: 1 por processo, o
      // gargalo é o chromium, não a fila.
      concurrency: 1,
      lockDuration: 120_000,
    },
  );

  assetCaptureWorker.on('failed', (job, err) => {
    logger.error('Job de captura de assets falhou', { jobId: job?.id, postId: job?.data.postId, error: err.message });
  });
  assetCaptureWorker.on('error', (err) => logger.error('Worker de captura de assets com erro', { error: err.message }));

  logger.info('Worker iniciado', { queue: ASSET_CAPTURE_QUEUE_NAME, concurrency: 1 });
  return assetCaptureWorker;
}

let exportWorker: Worker<CanvaExportParams> | null = null;

export function startCanvaExportWorker(): Worker<CanvaExportParams> {
  if (exportWorker) return exportWorker;

  exportWorker = new Worker<CanvaExportParams>(
    EXPORT_QUEUE_NAME,
    async (job: Job<CanvaExportParams>) => {
      const onProgress = async (done: number, total: number) => {
        // O progresso vive no próprio job: o cliente lê via GET do status, sem
        // precisar de sessão de WebSocket (o editor não tem uma).
        await job.updateProgress({ done, total });
      };
      const result = job.data.mode === 'pptx'
        ? await runCanvaPptxExport(job.data, onProgress)
        : await runCanvaExport(job.data, onProgress);

      // Salva os dados do design no banco após o export ter sucesso
      try {
        const designName = await getCanvaDesignName(job.data.userId, result.designId).catch(() => null);
        await prisma.post.update({
          where: { id: job.data.postId },
          data: {
            canvaDesignId: result.designId,
            canvaExportUrl: result.designUrl,
            canvaDesignName: designName,
            canvaLastSyncedAt: new Date(),
          },
        });
      } catch (dbErr) {
        logger.error('Falha ao atualizar post com dados do Canva após export', { error: (dbErr as Error).message });
      }

      return result;
    },
    {
      prefix: config.bullmqPrefix,
      connection: makeConnection(),
      // Cada slide é um render full-res no chromium. Concorrência 1 por processo
      // mantém o uso de memória previsível — o gargalo real é o chromium, não o IO.
      concurrency: 1,
      lockDuration: 120_000,
    },
  );

  exportWorker.on('failed', (job, err) => {
    if (err instanceof CanvaSessionExpiredError) {
      logger.error('Job de export do Canva falhou: sessão expirada', {
        jobId: job?.id,
        userId: job?.data.userId,
        postId: job?.data.postId,
        error: err.message,
      });
    } else {
      logger.error('Job de export do Canva falhou', { jobId: job?.id, error: err.message });
    }
  });
  exportWorker.on('error', (err) => logger.error('Worker de export com erro', { error: err.message }));

  logger.info('Worker iniciado', { queue: EXPORT_QUEUE_NAME, concurrency: 1 });
  return exportWorker;
}

let worker: Worker<PipelineParams> | null = null;
let zombieSweepTimer: ReturnType<typeof setInterval> | null = null;

function sweepZombieGeneratingPosts(): void {
  const ZOMBIE_MIN = 45;
  prisma.post.updateMany({
    where: { status: 'GENERATING', updatedAt: { lt: new Date(Date.now() - ZOMBIE_MIN * 60_000) } },
    data: { status: 'FAILED' },
  }).then((r) => {
    if (r.count > 0) logger.info('Posts GENERATING órfãos marcados como FAILED', { count: r.count, olderThanMin: ZOMBIE_MIN });
  }).catch((e) => logger.error('Varredura de posts zumbis falhou', { error: (e as Error).message }));
}

/**
 * Sobe o worker que consome a fila e roda o pipeline. Pode rodar no mesmo
 * processo da API (deploy simples) ou num processo separado (`worker.ts`).
 */
export function startPipelineWorker(): Worker<PipelineParams> {
  if (worker) return worker;

  worker = new Worker<PipelineParams>(
    QUEUE_NAME,
    async (job: Job<PipelineParams>) => {
      try {
        await runPipeline(job.data);
      } catch (err) {
        const isCancellation = err instanceof Error && err.message === 'Generation cancelled by user';
        if (isCancellation) {
          logger.info('Job de pipeline interrompido pelo usuário no worker.', { jobId: job.id, sessionId: job.data.sessionId });
          return;
        }
        throw err;
      }
    },
    {
      prefix: config.bullmqPrefix,
      connection: makeConnection(),
      concurrency: config.pipelineConcurrency,
      lockDuration: 120_000,
    },
  );

  worker.on('failed', async (job, err) => {
    const attempts = job?.opts.attempts ?? 1;
    const made = job?.attemptsMade ?? 0;
    const isFinal = made >= attempts;
    logger.error('Job de pipeline falhou', { jobId: job?.id, attempt: made, maxAttempts: attempts, error: err.message });
    // Só avisa o usuário quando esgotaram as tentativas — evita ruído em retries.
    if (isFinal && job?.data.sessionId) {
      const sessionId = job.data.sessionId;
      try {
        await updateSession(sessionId, {
          phase: 'error',
          workerStatus: 'error',
          progress: 0,
          progressLabel: '',
        });
        const session = await getSession(sessionId);
        if (session) {
          ws.sessionState(sessionId, {
            phase: session.phase,
            messages: session.messages,
            currentDesign: session.currentDesign,
            workerStatus: session.workerStatus,
            reviewMode: session.reviewMode,
            activeQuestion: session.activeQuestion,
            progress: session.progress,
            progressLabel: session.progressLabel,
          });
        }
      } catch (stateError) {
        logger.error('Não foi possível persistir a falha final do pipeline', {
          sessionId,
          error: stateError instanceof Error ? stateError.message : String(stateError),
        });
      }
      ws.error(job.data.sessionId, `Erro na geração: ${err.message}`);
      // Sem retry pela frente: o que o usuário deixou pendente não terá quem consuma.
      // Devolve ao campo de mensagem em vez de deixar a orientação parada. (O estado
      // da sessão pode ainda constar como `running`; a varredura não depende disso.)
      void expirePendingAdvice(job.data.sessionId, 'failed');
    }
  });

  worker.on('error', (err) => logger.error('Worker de pipeline com erro', { error: err.message }));

  // Zumbis de crash: um restart no meio da geração deixava posts GENERATING
  // órfãos para sempre. Com o postId no job, o retry retoma o post; o que
  // continua GENERATING além de qualquer geração plausível não tem job vivo
  // por trás — é FAILED. (45min cobre com folga decks grandes e não alcança
  // gerações legítimas de outro processo em deploys multi-worker.)
  if (config.zombiePostSweepEnabled) {
    sweepZombieGeneratingPosts();
    if (!zombieSweepTimer) {
      zombieSweepTimer = setInterval(sweepZombieGeneratingPosts, 15 * 60_000);
      zombieSweepTimer.unref?.();
    }
  }

  logger.info('Worker iniciado', { queue: QUEUE_NAME, concurrency: config.pipelineConcurrency });
  return worker;
}

/** Fecha filas e workers de forma limpa (shutdown). */
export async function closeQueue(): Promise<void> {
  if (zombieSweepTimer) {
    clearInterval(zombieSweepTimer);
    zombieSweepTimer = null;
  }
  await worker?.close();
  await exportWorker?.close();
  await deckWorker?.close();
  await assetCaptureWorker?.close();
  await pipelineQueue.close();
  await canvaExportQueue.close();
  await deckExportQueue.close();
  await assetCaptureQueue.close();
}
