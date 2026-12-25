// Perguntas da plateia numa apresentação hospedada — ao vivo, não histórico
// permanente: existe enquanto a sessão de apresentação dura (TTL no Redis),
// some sozinho depois. O palestrante liga/desliga; a plateia só escreve, nunca
// lê as perguntas dos outros (evita expor conteúdo anônimo de um visitante pro
// outro, e simplifica — é uma caixa de perguntas, não uma sala de chat).

import crypto from 'crypto';
import { redis } from '../infra/redis.js';
import { onEvent, publish, subscribe } from '../infra/eventBus.js';

const MAX_MESSAGES = 200;
const TTL_SECONDS = 60 * 60 * 24; // 24h — cobre uma apresentação ao vivo com folga
const MAX_MESSAGE_LENGTH = 500;
const PRESENTATION_EVENT_PATTERN = 'presentation:chat:*:events';

export interface PresentationChatMessage {
  id: string;
  text: string;
  createdAt: number;
}

type PresentationEventListener = (payload: Record<string, unknown>) => void;

const listenersByChannel = new Map<string, Set<PresentationEventListener>>();
let listenerRegistered = false;
let subscriptionPromise: Promise<void> | null = null;

const enabledKey = (slug: string) => `presentation:chat:${slug}:enabled`;
const messagesKey = (slug: string) => `presentation:chat:${slug}:messages`;
export const eventsChannel = (slug: string) => `presentation:chat:${slug}:events`;

async function ensurePresentationBus(): Promise<void> {
  if (!listenerRegistered) {
    listenerRegistered = true;
    onEvent((channel, event) => {
      const set = listenersByChannel.get(channel);
      if (!set || set.size === 0) return;
      const payload = (event.data && typeof event.data === 'object'
        ? { type: event.type, ...(event.data as Record<string, unknown>) }
        : { type: event.type, data: event.data }) as Record<string, unknown>;
      for (const listener of set) {
        try {
          listener(payload);
        } catch {
          // Um ouvinte isolado falhando não pode derrubar os demais visitantes.
        }
      }
    });
  }

  if (!subscriptionPromise) {
    subscriptionPromise = subscribe(PRESENTATION_EVENT_PATTERN).catch((err) => {
      subscriptionPromise = null;
      throw err;
    });
  }
  await subscriptionPromise;
}

/**
 * Inscreve um visitante SSE usando a conexão ÚNICA do EventBus (zero `redis.duplicate()`
 * por visitante). Devolve uma função idempotente de descadastro.
 */
export async function subscribePresentationEvents(
  slug: string,
  listener: PresentationEventListener,
): Promise<() => void> {
  await ensurePresentationBus();
  const channel = eventsChannel(slug);
  let set = listenersByChannel.get(channel);
  if (!set) {
    set = new Set();
    listenersByChannel.set(channel, set);
  }
  set.add(listener);

  let removed = false;
  return () => {
    if (removed) return;
    removed = true;
    const current = listenersByChannel.get(channel);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listenersByChannel.delete(channel);
  };
}

/** Só para testes unitários limparem o estado do multiplexador entre cenários. */
export function resetPresentationEventsForTest(): void {
  listenersByChannel.clear();
  listenerRegistered = false;
  subscriptionPromise = null;
}


export async function isChatEnabled(slug: string): Promise<boolean> {
  const val = await redis.get(enabledKey(slug));
  return val === '1';
}

export async function setChatEnabled(slug: string, enabled: boolean): Promise<void> {
  if (enabled) {
    await redis.set(enabledKey(slug), '1', 'EX', TTL_SECONDS);
  } else {
    await redis.del(enabledKey(slug));
  }
  // Notifica ouvintes em tempo real (SSE) via EventBus compartilhado
  try {
    publish(eventsChannel(slug), { type: 'chat_toggle', data: { enabled } });
  } catch { /* publish is best-effort */ }
}

export async function addChatMessage(slug: string, text: string): Promise<PresentationChatMessage | null> {
  const trimmed = text.trim().slice(0, MAX_MESSAGE_LENGTH);
  if (!trimmed) return null;

  const message: PresentationChatMessage = { id: crypto.randomUUID(), text: trimmed, createdAt: Date.now() };
  const key = messagesKey(slug);
  await redis.rpush(key, JSON.stringify(message));
  // Teto de tamanho — uma apresentação lotada não deve crescer a lista pra sempre.
  await redis.ltrim(key, -MAX_MESSAGES, -1);
  await redis.expire(key, TTL_SECONDS);

  // Transmite a nova mensagem instantaneamente via SSE (EventBus único)
  try {
    publish(eventsChannel(slug), { type: 'new_message', data: { message } });
  } catch { /* publish is best-effort */ }

  return message;
}

export async function getChatMessages(slug: string): Promise<PresentationChatMessage[]> {
  const raw = await redis.lrange(messagesKey(slug), 0, -1);
  return raw
    .map((item) => {
      try { return JSON.parse(item) as PresentationChatMessage; } catch { return null; }
    })
    .filter((m): m is PresentationChatMessage => !!m);
}

/** Limpa tudo — chamado ao despublicar (o slug antigo nunca mais é acessível mesmo). */
export async function clearChat(slug: string): Promise<void> {
  await Promise.all([redis.del(enabledKey(slug)), redis.del(messagesKey(slug))]);
}

