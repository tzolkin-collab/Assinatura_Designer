import { randomUUID } from 'crypto';
import {
  RECENT_TTL,
  SESSION_TTL,
  recentKey,
  redis,
  sessionDesignKey,
  sessionMetaKey,
  sessionMsgsKey,
} from '../infra/redis.js';
import { sleep } from '../infra/utils.js';
import type { DesignFormat } from '../design/canvasSize.js';
import type { AnsweredQuestion, FabricaQuestion, ReviewMode, SessionPhase, WorkerStatus } from './sessionState.js';

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatAttachment {
  name: string;
  mimeType: string;
  dataBase64?: string;
  /** Conteúdo textual extraído de anexos .txt/.md/.csv pequenos após remoção do base64. */
  textContent?: string;
  /** URL pública no R2, preenchida ao receber o anexo (ver brain/index.ts). Permite
   *  reaproveitar a imagem na geração (embutida no deck) sem carregar o base64
   *  de volta — antes o anexo só existia como base64 e nunca saía do chat. */
  url?: string;
}

export interface ChatMessage {
  role: ChatRole;
  content: string;
  timestamp: number;
  attachments?: ChatAttachment[];
  toolCall?: { name: string; args: object };
  /**
   * Resposta de controle a uma pausa do pipeline ("sim, pode seguir", o clique em
   * "Aprovar roteiro e gerar"). Aparece no chat como qualquer mensagem, mas não é
   * pedido de design: fica fora do briefing das próximas gerações.
   */
  pauseReply?: boolean;
}

export interface FabricaSession {
  id: string;
  userId?: string;
  brandSlug: string;
  /**
   * Pasta de destino do deck que esta sessão vai gerar. É a sessão que carrega isto
   * porque o Post só nasce lá no fim do pipeline — e sem um destino combinado ANTES,
   * o deck caía solto na raiz e o usuário tinha de ir caçá-lo na galeria.
   * `null`/ausente = raiz (sem pasta), que continua sendo o default.
   */
  folderId?: string | null;
  phase: SessionPhase;
  reviewMode: ReviewMode;
  /** Último progresso emitido. Persistido de propósito: `ws.progress` é
   *  fire-and-forget para socket ABERTO — quem estava desconectado (troca de
   *  aba, wifi, restart do backend) perdia os eventos e, ao reconectar, via
   *  "Preparando… · 0%" enquanto a geração ia no slide 5 de 7. Guardado aqui,
   *  o `session:state` do reconnect devolve o estado real. */
  progress?: number;
  progressLabel?: string;
  activeQuestion?: FabricaQuestion | null;
  /**
   * Decisões do modo guiado já tomadas nesta conversa (pergunta → resposta). É a memória
   * que o modelo não tem: sem ela ele refazia a mesma pergunta a cada turno e o cartão
   * voltava à tela como pop-up. Ver studio/questionLedger.ts e
   * docs/features/06_modo_guiado_pergunta_ativa.md.
   */
  answeredQuestions?: AnsweredQuestion[];
  /** Quantas perguntas DO MODELO esta conversa já mostrou (teto em MAX_MODEL_QUESTIONS). */
  modelQuestionCount?: number;
  /**
   * Roteiro aguardando aprovação (fluxo copy-first): o brain planeja ANTES de
   * gerar quando há copy oficial, mostra a estrutura no chat e só enfileira o
   * pipeline depois do "aprovar". Estrutural (não importa o tipo do planner)
   * para não acoplar o Redis aos agents.
   */
  pendingPlan?: {
    format: DesignFormat;
    /** Proporção pedida pro Design (1:1 default) — apresentação ignora, sempre 16:9. */
    aspectRatio?: string;
    skeleton: Array<{ title: string; goal: string; layout_type: string; order: number; copy?: string }>;
    sourceCopy?: string;
    brief: string;
    attachmentImages?: Array<{ url: string; name: string; role?: 'style-reference' | 'content-asset' }>;
  } | null;
  /**
   * Último roteiro APROVADO (manual ou automático) que foi para a geração. Fica depois que o pendingPlan
   * morre para a regeneração total, após recusar o resultado, reaproveitar a estrutura e a copy aprovadas
   * em vez de partir de um briefing vazio. Zerado quando uma nova geração nasce sem copy.
   */
  lastApprovedSkeleton?: Array<{ title: string; goal: string; layout_type: string; order: number; copy?: string }> | null;
  /**
   * Pausa estratégica (Amostra de Estilo): o pipeline gera apenas o slide 0 e
   * pausa aguardando o usuário aprovar o estilo visual antes de continuar.
   */
  pendingStyleProof?: {
    format: DesignFormat;
    aspectRatio?: string;
    postId: string;
    skeleton: Array<{ title: string; goal: string; layout_type: string; order: number; copy?: string }>;
    brief: string;
    sourceCopy?: string;
  } | null;
  /**
   * Bundle de reaproveitamento "meio-termo" da Biblioteca de Mídia: a IA achou um
   * asset que talvez sirva mas não tem certeza — em vez de decidir sozinha, o
   * pipeline pausa e mostra o(s) candidato(s) pro usuário aprovar ou pedir pra
   * gerar do zero. `enrichedSkeleton` já traz as imagens NÃO-ambíguas resolvidas
   * (mesmo shape que SlideSkeletonItem, com imageUrl/svgMarkup quando aplicável).
   */
  pendingImageCandidates?: {
    format: DesignFormat;
    aspectRatio?: string;
    postId: string;
    enrichedSkeleton: Array<{
      title: string; goal: string; layout_type: string; order: number;
      copy?: string; imageHint?: string; imageUrl?: string; svgMarkup?: string;
    }>;
    candidates: Array<{ slideIndex: number; hint: string; assetUrl: string; assetName: string }>;
    brief: string;
    sourceCopy?: string;
  } | null;
  /**
   * Regra de foto real (Cérebro de IA §5, "comportamento estrutural do sistema"): a pessoa a
   * ativa ou confirma NO CHAT antes da primeira geração da conversa. Com `'on'` só entram fotos
   * reais fornecidas, nunca pessoa gerada nem banco de imagem, e a área sem foto fica reservada.
   * Vale para a conversa inteira, em qualquer projeto: não depende de a marca ter ficha.
   */
  photoRule?: 'on';
  /**
   * Opção de modelo da arte da peça desta conversa (ai/artistModel.ts). Gravada quando uma geração
   * nova entra na fila; retomadas de pausa e ajustes na peça pronta usam a mesma, para o deck não
   * misturar modelos. null ou ausente = o modelo de sempre.
   */
  artistChoice?: 'padrao' | 'alternativo' | null;
  /**
   * Formato que ESTA conversa já declarou, gravado quando a mensagem chega com ele. A barra de
   * formatos da tela volta para "Livre" depois de cada envio, então da segunda mensagem em diante
   * ela não diz mais que peça vem aí; a conversa, sim. Serve só para a janela de ativação
   * recomendar o modelo da arte (ai/artistModel.ts) enquanto não existe roteiro — havendo
   * roteiro, o formato e a contagem de slides saem dele. null ou ausente = nada declarado.
   */
  declaredFormat?: DesignFormat | null;
  /**
   * Geração parada esperando a pessoa ativar/confirmar a regra de foto real. Guarda o que foi
   * pedido para retomar exatamente igual quando ela responder (sem passar pelo LLM).
   */
  pendingPhotoRule?: {
    format: DesignFormat;
    isProof: boolean;
    aspectRatio?: string;
    imagePreference?: 'force-ai' | 'unsplash' | 'unsplash-remix';
  } | null;
  /**
   * Resultado do último review automático, guardado pelo pipeline para o
   * `review:decline` virar um [EDIT] cirúrgico (só os slides com deviation) em vez
   * de regenerar o deck inteiro. Limpo pelo brain no approve/decline.
   * Estrutural (não importa o tipo do reviewer) para não acoplar o Redis aos agents.
   */
  pendingReview?: {
    score: number;
    feedback: string;
    deviations: Array<{
      type?: string;
      severity?: string;
      slideIndex: number;
      description?: string;
      fix?: string;
    }>;
  } | null;
  messages: ChatMessage[];
  currentDesign: unknown[];
  workerStatus: WorkerStatus;
  createdAt: number;
  updatedAt: number;
}

/** Campos escalares da sessão (tudo menos `messages` e `currentDesign`). */
export type SessionMeta = Omit<FabricaSession, 'messages' | 'currentDesign'>;

function metaToHash(meta: Partial<SessionMeta>): Record<string, string> {
  const hash: Record<string, string> = {};
  for (const [campo, valor] of Object.entries(meta)) {
    if (valor === undefined) continue;
    hash[campo] = JSON.stringify(valor);
  }
  return hash;
}

function hashToMeta(hash: Record<string, string>): SessionMeta {
  const meta: Record<string, unknown> = {};
  for (const [campo, valor] of Object.entries(hash)) {
    try {
      meta[campo] = JSON.parse(valor);
    } catch {
      meta[campo] = valor;
    }
  }
  return meta as SessionMeta;
}

export async function createSession(
  sessionId: string,
  brandSlug: string,
  userId?: string,
  reviewMode: ReviewMode = 'manual',
  folderId?: string | null,
): Promise<FabricaSession> {
  const now = Date.now();
  const session: FabricaSession = {
    id: sessionId,
    userId,
    brandSlug,
    folderId: folderId ?? null,
    phase: 'listening',
    reviewMode,
    activeQuestion: null,
    answeredQuestions: [],
    modelQuestionCount: 0,
    pendingReview: null,
    pendingPlan: null,
    pendingStyleProof: null,
    pendingImageCandidates: null,
    pendingPhotoRule: null,
    messages: [],
    currentDesign: [],
    workerStatus: 'idle',
    createdAt: now,
    updatedAt: now,
  };

  const { messages: _m, currentDesign: _d, ...meta } = session;

  await redis
    .multi()
    .del(sessionMsgsKey(sessionId), sessionDesignKey(sessionId))
    .hset(sessionMetaKey(sessionId), metaToHash(meta))
    .expire(sessionMetaKey(sessionId), SESSION_TTL)
    .setex(recentKey(sessionId), RECENT_TTL, '1')
    .exec();

  return session;
}

export async function getSession(sessionId: string): Promise<FabricaSession | null> {
  const resultados = await redis
    .multi()
    .hgetall(sessionMetaKey(sessionId))
    .lrange(sessionMsgsKey(sessionId), 0, -1)
    .get(sessionDesignKey(sessionId))
    .expire(sessionMetaKey(sessionId), SESSION_TTL)
    .expire(sessionMsgsKey(sessionId), SESSION_TTL)
    .expire(sessionDesignKey(sessionId), SESSION_TTL)
    .setex(recentKey(sessionId), RECENT_TTL, '1')
    .exec();

  if (!resultados) return null;

  const hash = (resultados[0]?.[1] ?? {}) as Record<string, string>;
  if (Object.keys(hash).length === 0) return null;

  const mensagensCruas = (resultados[1]?.[1] ?? []) as string[];
  const designCru = resultados[2]?.[1] as string | null;

  return {
    ...hashToMeta(hash),
    messages: mensagensCruas.map((raw) => JSON.parse(raw) as ChatMessage),
    currentDesign: designCru ? (JSON.parse(designCru) as unknown[]) : [],
  };
}

export async function getSessionMeta(sessionId: string): Promise<SessionMeta | null> {
  const hash = await redis.hgetall(sessionMetaKey(sessionId));
  if (Object.keys(hash).length === 0) return null;
  return hashToMeta(hash);
}

const sessionChains = new Map<string, Promise<unknown>>();
const LOCK_TTL_MS = 5000;
const LOCK_WAIT_MS = 3000;
const RELEASE_LUA = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

async function acquireRedisLock(key: string, token: string): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < LOCK_WAIT_MS) {
    const ok = await redis.set(key, token, 'PX', LOCK_TTL_MS, 'NX');
    if (ok === 'OK') return true;
    await sleep(15 + Math.floor(Math.random() * 25));
  }
  return false;
}

async function withSessionLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
  const prev = sessionChains.get(sessionId) ?? Promise.resolve();
  const run = prev.then(async () => {
    const lockKey = `lock:fabrica:session:${sessionId}`;
    const token = randomUUID();
    let locked = false;
    try { locked = await acquireRedisLock(lockKey, token); } catch { locked = false; }
    try {
      return await fn();
    } finally {
      if (locked) {
        try { await redis.eval(RELEASE_LUA, 1, lockKey, token); } catch { /* TTL expira sozinho */ }
      }
    }
  });
  const guarded = run.then(() => undefined, () => undefined);
  sessionChains.set(sessionId, guarded);
  try {
    return await run;
  } finally {
    if (sessionChains.get(sessionId) === guarded) sessionChains.delete(sessionId);
  }
}

export async function setSessionProgress(
  sessionId: string,
  progress: number,
  progressLabel: string,
): Promise<void> {
  const existe = await redis.exists(sessionMetaKey(sessionId));
  if (!existe) return;
  await redis
    .multi()
    .hset(sessionMetaKey(sessionId), metaToHash({ progress, progressLabel, updatedAt: Date.now() }))
    .expire(sessionMetaKey(sessionId), SESSION_TTL)
    .exec();
}

export async function updateSession(
  sessionId: string,
  patch: Partial<FabricaSession>,
): Promise<void> {
  await withSessionLock(sessionId, async () => {
    const existe = await redis.exists(sessionMetaKey(sessionId));
    if (!existe) return;

    const { messages, currentDesign, ...meta } = patch;
    const tx = redis.multi();

    tx.hset(sessionMetaKey(sessionId), metaToHash({ ...meta, updatedAt: Date.now() }));

    if (currentDesign !== undefined) {
      tx.setex(sessionDesignKey(sessionId), SESSION_TTL, JSON.stringify(currentDesign));
    }

    if (messages !== undefined) {
      tx.del(sessionMsgsKey(sessionId));
      if (messages.length > 0) {
        tx.rpush(sessionMsgsKey(sessionId), ...messages.map((m) => JSON.stringify(m)));
      }
    }

    tx.expire(sessionMetaKey(sessionId), SESSION_TTL);
    tx.expire(sessionMsgsKey(sessionId), SESSION_TTL);
    tx.expire(sessionDesignKey(sessionId), SESSION_TTL);
    tx.setex(recentKey(sessionId), RECENT_TTL, '1');

    await tx.exec();
  });
}

const APPEND_MESSAGE_LUA = `
if redis.call('exists', KEYS[1]) == 0 then return 0 end
redis.call('rpush', KEYS[2], ARGV[1])
redis.call('hset', KEYS[1], 'updatedAt', ARGV[2])
redis.call('expire', KEYS[1], ARGV[3])
redis.call('expire', KEYS[2], ARGV[3])
redis.call('setex', KEYS[3], ARGV[4], '1')
return 1
`;

export async function appendMessage(sessionId: string, msg: ChatMessage): Promise<void> {
  await redis.eval(
    APPEND_MESSAGE_LUA,
    3,
    sessionMetaKey(sessionId),
    sessionMsgsKey(sessionId),
    recentKey(sessionId),
    JSON.stringify(msg),
    JSON.stringify(Date.now()),
    String(SESSION_TTL),
    String(RECENT_TTL),
  );
}

export async function getRecentSession(sessionId: string): Promise<FabricaSession | null> {
  const recente = await redis.exists(recentKey(sessionId));
  if (!recente) return null;
  return getSession(sessionId);
}
