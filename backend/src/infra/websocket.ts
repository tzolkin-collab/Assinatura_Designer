import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import { verifyAuthToken } from '../auth/jwt.js';
import { publish, sessionChannel, onEvent, subscribe, initEventBus, type BusEvent } from './eventBus.js';
import { logger } from './logger.js';
import { setSessionProgress, updateSession } from '../studio/sessionStore.js';
import { runWithAiContext } from '../ai/aiContext.js';
import { NATIVE_AI_MESSAGE, estimateNativeAiMany, isNativeAiGateOn } from '../ai/nativeAiGate.js';
import { toArtistChoice, toDesignFormat } from '../ai/artistModel.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export type WsEventType =
  | 'native_ai:required'
  | 'agent:token'
  | 'agent:end'
  | 'agent:tool_call'
  | 'agent:tool_result'
  | 'design:update'
  | 'design:slide'
  | 'job:progress'
  | 'job:done'
  | 'job:error'
  | 'notification'
  | 'session:state'
  | 'thinking'
  | 'error'
  | 'image:proposal:start'
  | 'image:proposal:done'
  | 'image:proposal:error'
  // Orientações em tempo real (lib/advice.ts). Nome pontuado de propósito: é o
  // contrato pedido para a lista "Orientações" do cliente.
  | 'advice.queued'
  | 'advice.applied'
  | 'advice.updated'
  | 'advice.removed'
  | 'advice.expired'
  // O pipeline parou por pedido do usuário ("Pausar e enviar") mantendo o que gerou.
  | 'generation.interrupted';

export interface WsEvent {
  type: WsEventType;
  data: unknown;
}

export type WsInboundType =
  | 'message'
  | 'question:answer'
  | 'review:approve'
  | 'review:decline'
  | 'mode:set'
  | 'generation:cancel'
  // Orientações em tempo real e "Pausar e enviar" (ver lib/advice.ts, lib/interrupt.ts).
  | 'advice:send'
  | 'advice:update'
  | 'advice:remove'
  | 'advice:dismiss'
  | 'message:interrupt';

export interface WsAttachment {
  name: string;
  mimeType: string;
  dataBase64: string;
}

export interface WsInbound {
  type: WsInboundType;
  data?: unknown;
}

// Notification card (canto inferior direito, estilo code AI tools)
export interface NotificationPayload {
  kind: 'done' | 'needs_review' | 'error';
  message: string;
  sessionId: string;
}

// ── Connection store ──────────────────────────────────────────────────────────

interface ClientMeta {
  ws: WebSocket;
  userId?: string;
  sessionId: string;
}

const sessionClients = new Map<string, Set<ClientMeta>>();

function register(meta: ClientMeta) {
  if (!sessionClients.has(meta.sessionId)) sessionClients.set(meta.sessionId, new Set());
  sessionClients.get(meta.sessionId)!.add(meta);
}

function unregister(meta: ClientMeta) {
  const set = sessionClients.get(meta.sessionId);
  if (!set) return;
  set.delete(meta);
  if (set.size === 0) sessionClients.delete(meta.sessionId);
}

// ── Message handlers (plugado pelo Brain agent) ───────────────────────────────

type MessageHandler = (sessionId: string, userId: string | undefined, data: unknown) => Promise<void>;

// Ações do chat que chamam o agente ou disparam uma geração: todas exigem a ativação da IA nativa.
// Aprovar, cancelar, trocar de modo e mexer nas orientações não gastam IA e passam direto.
const NATIVE_AI_WS_TYPES: ReadonlySet<string> = new Set(['message', 'message:interrupt', 'question:answer', 'review:decline']);

/**
 * Guarda na conversa o formato que a mensagem declarou (a barra de formatos da tela).
 *
 * A barra volta para "Livre" depois de cada envio, então só a primeira mensagem o informa; sem
 * guardá-lo, a janela de ativação da mensagem seguinte não sabe mais que peça vem aí e recomenda
 * o modelo de deck para um post de um slide. A sessão é criada pelo Brain na primeira mensagem:
 * antes disso `updateSession` não faz nada, e a janela daquela mensagem ainda tem a barra. Falha
 * aqui não derruba a mensagem — no pior caso a recomendação volta a ser a de "sem formato".
 */
async function rememberDeclaredFormat(sessionId: string, data: unknown): Promise<void> {
  const declaredFormat = toDesignFormat((data as { format?: unknown } | null | undefined)?.format);
  if (!declaredFormat) return;
  try {
    await updateSession(sessionId, { declaredFormat });
  } catch (err) {
    logger.warn('Não foi possível guardar o formato declarado da conversa', {
      sessionId,
      error: (err as Error).message,
    });
  }
}

const handlers = new Map<WsInboundType, MessageHandler>();

export function onWsMessage(type: WsInboundType, handler: MessageHandler) {
  handlers.set(type, handler);
}

// ── Distribuição local de eventos do EventBus para WS ─────────────────────────
//
// O EventBus entrega eventos de QUALQUER processo via Redis Pub/Sub. Este
// listener pega cada evento e distribui para os clientes WS deste processo.
// Antes, `broadcast()` era a única forma de alcançar os clientes — agora ela
// publica no EventBus, e o subscriber local é quem entrega para o WS.

function deliverToLocalClients(sessionId: string, event: WsEvent): void {
  const clients = sessionClients.get(sessionId);
  if (!clients) return;
  const data = JSON.stringify(event);
  for (const { ws: socket } of clients) {
    if (socket.readyState === WebSocket.OPEN) socket.send(data);
  }
}

// ── Init ──────────────────────────────────────────────────────────────────────

export async function initWebSocket(server: Server): Promise<WebSocketServer> {
  // Inicializa o EventBus e subscreve ao pattern de sessões.
  // O subscriber recebe eventos de TODOS os processos (API + workers) e entrega
  // para os clientes WS conectados a ESTE processo.
  await initEventBus();
  await subscribe('session:*');

  onEvent((channel, event) => {
    // channel = "session:<sessionId>"
    const prefix = 'session:';
    if (!channel.startsWith(prefix)) return;
    const sessionId = channel.slice(prefix.length);
    deliverToLocalClients(sessionId, event as WsEvent);
  });

  const wss = new WebSocketServer({
    server,
    path: '/ws',
    // Aceita o subprotocolo "bearer" (o token vem junto no header). Selecionar um
    // protocolo faz o handshake devolver o header e o cliente ficar satisfeito.
    handleProtocols: (protocols) => (protocols.has('bearer') ? 'bearer' : false),
  });

  wss.on('connection', (wsConn: WebSocket, req) => {
    const url = new URL(req.url ?? '/', `http://localhost`);
    const sessionId = url.searchParams.get('sessionId');

    // Token via Sec-WebSocket-Protocol ("bearer, <jwt>") em vez do query string,
    // que pode acabar em logs de proxy/servidor.
    const protoHeader = (req.headers['sec-websocket-protocol'] ?? '') as string;
    const token = protoHeader.split(',').map((s) => s.trim()).find((p) => p && p !== 'bearer') ?? null;

    if (!token || !sessionId) {
      wsConn.close(1008, 'Missing token or sessionId');
      return;
    }

    let userId: string | undefined;
    try {
      const payload = verifyAuthToken(token);
      userId = payload.userId;
    } catch {
      wsConn.close(1008, 'Invalid token');
      return;
    }

    const meta: ClientMeta = { ws: wsConn, userId, sessionId };
    register(meta);

    wsConn.on('message', async (raw) => {
      let msg: WsInbound;
      try {
        msg = JSON.parse(raw.toString()) as WsInbound;
      } catch {
        return;
      }
      const handler = handlers.get(msg.type);
      if (!handler) return;
      // A IA nativa precisa ser ativada a cada uso. A tela manda `nativeAi: true` só depois que a
      // pessoa confirma e vê a expectativa de gasto. Mensagem de chat sem ativação nem chega ao
      // agente: o servidor devolve a estimativa e a tela pergunta.
      const nativeAi = (msg.data as { nativeAi?: unknown } | null | undefined)?.nativeAi === true;
      // Modelo da arte que a pessoa deixou marcado na mesma janela. Só as opções conhecidas passam:
      // a tela nunca escolhe um modelo pelo nome.
      const artistChoice = toArtistChoice((msg.data as { artistChoice?: unknown } | null | undefined)?.artistChoice);
      if (NATIVE_AI_WS_TYPES.has(msg.type) && isNativeAiGateOn() && !nativeAi) {
        const estimates = await estimateNativeAiMany(['chat', 'pipeline']);
        broadcast(sessionId, { type: 'native_ai:required', data: { message: NATIVE_AI_MESSAGE, estimates } });
        return;
      }
      await rememberDeclaredFormat(sessionId, msg.data);
      await runWithAiContext({ sessionId, userId, nativeAi, artistChoice, feature: 'chat', requestId: sessionId }, () =>
        handler(sessionId, userId, msg.data),
      ).catch((e) =>
        logger.error('[WS handler error]', { type: msg.type, error: (e as Error).message }),
      );
    });

    wsConn.on('close', () => unregister(meta));
    wsConn.on('error', (err) => logger.error('[WS client error]', { error: err.message }));
  });

  wss.on('error', (err) => logger.error('[WS server error]', { error: err.message }));
  return wss;
}

// ── Broadcast helpers ─────────────────────────────────────────────────────────
//
// A API pública (`ws.*`) NÃO MUDA — callers continuam usando `ws.token(sessionId, ...)`
// como antes. A diferença: agora `broadcast()` publica no EventBus via Redis,
// e o subscriber local distribui para os clientes WS deste processo. Isso
// significa que um worker em processo separado chamando `ws.progress(...)` agora
// funciona — o evento viaja pelo Redis até o processo da API que tem os WS.

export function broadcast(sessionId: string, event: WsEvent): void {
  publish(sessionChannel(sessionId), event as BusEvent);
}

function persistirProgresso(sessionId: string, percent: number, label: string): void {
  void setSessionProgress(sessionId, percent, label).catch((err: unknown) => {
    logger.warn('Progresso não persistido na sessão (fail-open)', {
      sessionId, error: err instanceof Error ? err.message : String(err),
    });
  });
}

export const ws = {
  emit: (sessionId: string, type: WsEventType, data: unknown) =>
    broadcast(sessionId, { type, data }),

  token: (sessionId: string, token: string) =>
    broadcast(sessionId, { type: 'agent:token', data: { token } }),

  end: (sessionId: string) =>
    broadcast(sessionId, { type: 'agent:end', data: {} }),

  toolCall: (sessionId: string, name: string, args: object) =>
    broadcast(sessionId, { type: 'agent:tool_call', data: { name, args } }),

  toolResult: (sessionId: string, name: string, result: unknown) =>
    broadcast(sessionId, { type: 'agent:tool_result', data: { name, result } }),

  designUpdate: (sessionId: string, pages: unknown[]) =>
    broadcast(sessionId, { type: 'design:update', data: { pages } }),

  // Delta de UM slide durante a geração progressiva. Evita o O(n²) de reenviar o
  // design inteiro a cada slide: manda só o slide novo + o envelope leve (sem o
  // array de slides). O front reconstrói o mesmo envelope acumulando os deltas.
  designSlide: (
    sessionId: string,
    payload: { index: number; total: number; slide: unknown; envelope: unknown },
  ) => broadcast(sessionId, { type: 'design:slide', data: payload }),

  // Emite E PERSISTE. O broadcast só alcança socket aberto; sem gravar, quem
  // reconecta recebe um session:state sem progresso e vê "Preparando… · 0%" com
  // a geração já na metade. Fire-and-forget e fora do lock da sessão:
  // telemetria de estado nunca pode derrubar, atrasar nem entrar na fila da
  // geração que ela descreve.
  progress: (sessionId: string, percent: number, label: string) => {
    broadcast(sessionId, { type: 'job:progress', data: { percent, label } });
    persistirProgresso(sessionId, percent, label);
  },

  // Zera o progresso guardado junto com o fim. Sem isto o último valor emitido
  // (tipicamente < 100, com um rótulo tipo "Desenhando slide 6...") ficava na
  // sessão até o TTL, e o session:state de uma reabertura afirmava que uma
  // geração já concluída estava em andamento.
  done: (sessionId: string, postId: string) => {
    broadcast(sessionId, { type: 'job:done', data: { postId } });
    persistirProgresso(sessionId, 0, '');
  },

  // A geração PAROU a pedido do usuário mantendo os slides prontos. Não é `done`
  // (o deck não foi concluído) nem `error` (não falhou): o cliente volta ao estado
  // ocioso e mostra onde parou. Zera o progresso guardado pelo mesmo motivo do done.
  interrupted: (sessionId: string, info: { stage: string; slidesKept: number; total: number; postId?: string }) => {
    broadcast(sessionId, { type: 'generation.interrupted', data: info });
    persistirProgresso(sessionId, 0, '');
  },

  error: (sessionId: string, message: string) => {
    broadcast(sessionId, { type: 'job:error', data: { message } });
    persistirProgresso(sessionId, 0, '');
  },

  notify: (sessionId: string, payload: NotificationPayload) =>
    broadcast(sessionId, { type: 'notification', data: payload }),

  sessionState: (sessionId: string, state: unknown) =>
    broadcast(sessionId, { type: 'session:state', data: state }),
};
