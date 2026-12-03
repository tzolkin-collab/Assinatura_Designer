import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../helpers/client';

const { mockListeners, mockSubscribe, mockPublish } = vi.hoisted(() => {
  const listeners: Array<(channel: string, event: { type: string; data: unknown }) => void> = [];
  return {
    mockListeners: listeners,
    mockSubscribe: vi.fn(async () => undefined),
    mockPublish: vi.fn((channel: string, event: { type: string; data: unknown }) => {
      for (const l of listeners) l(channel, event);
    }),
  };
});

vi.mock('../../infra/eventBus', () => ({
  onEvent: (fn: (channel: string, event: { type: string; data: unknown }) => void) => {
    mockListeners.push(fn);
  },
  subscribe: mockSubscribe,
  publish: mockPublish,
}));

import { redis } from '../../infra/redis';
import {
  addChatMessage,
  resetPresentationEventsForTest,
  setChatEnabled,
  subscribePresentationEvents,
} from '../../export/presentationChat';

describe('Multiplexação SSE de apresentações via EventBus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListeners.length = 0;
    resetPresentationEventsForTest();
  });

  it('múltiplos visitantes compartilham UMA inscrição no EventBus sem redis.duplicate()', async () => {
    const recv1: Array<Record<string, unknown>> = [];
    const recv2: Array<Record<string, unknown>> = [];

    const unsub1 = await subscribePresentationEvents('deck-a', (p) => recv1.push(p));
    const unsub2 = await subscribePresentationEvents('deck-a', (p) => recv2.push(p));

    expect(mockSubscribe).toHaveBeenCalledTimes(1);
    expect(mockSubscribe).toHaveBeenCalledWith('presentation:chat:*:events');
    expect((redis as unknown as { duplicate?: unknown }).duplicate).toBeUndefined();

    await addChatMessage('deck-a', 'Qual o prazo?');
    expect(recv1).toHaveLength(1);
    expect(recv2).toHaveLength(1);
    expect(recv1[0]).toMatchObject({ type: 'new_message', message: { text: 'Qual o prazo?' } });

    unsub1();
    await setChatEnabled('deck-a', true);
    expect(recv1).toHaveLength(1); // unsub1 não recebe mais
    expect(recv2).toHaveLength(2);
    expect(recv2[1]).toEqual({ type: 'chat_toggle', enabled: true });

    unsub2();
  });
});
