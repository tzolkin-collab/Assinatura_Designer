import { describe, it, expect, vi } from 'vitest';
import {
  activateConversationAi,
  conversationAiOf,
  conversationAiSnapshot,
  deactivateConversationAi,
  ensureConversationAi,
  parseConversationAi,
  setConversationArtistChoice,
  subscribeConversationAi,
} from './nativeAiConversation';

// Decisão do Gustavo (03/12/2026): a IA do Designer pergunta uma vez por conversa.
// Cada teste usa uma conversa própria: o registro é do módulo e vive entre os testes.

describe('ensureConversationAi: ativou uma vez, não pergunta mais nesta conversa', () => {
  it('a primeira ação pergunta; as seguintes da mesma conversa seguem sem perguntar', async () => {
    const perguntar = vi.fn().mockResolvedValue({ ok: true, artistChoice: 'alternativo' });

    expect(await ensureConversationAi('conv-a', perguntar)).toEqual({ ok: true, artistChoice: 'alternativo' });
    expect(await ensureConversationAi('conv-a', perguntar)).toEqual({ ok: true, artistChoice: 'alternativo' });
    expect(await ensureConversationAi('conv-a', perguntar)).toEqual({ ok: true, artistChoice: 'alternativo' });

    expect(perguntar).toHaveBeenCalledTimes(1);
  });

  it('conversa nova pergunta de novo', async () => {
    const perguntar = vi.fn().mockResolvedValue({ ok: true });
    await ensureConversationAi('conv-b1', perguntar);
    await ensureConversationAi('conv-b2', perguntar);
    expect(perguntar).toHaveBeenCalledTimes(2);
  });

  it('quem não ativa não liga a conversa: a próxima ação pergunta de novo', async () => {
    const perguntar = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValueOnce({ ok: true });
    expect(await ensureConversationAi('conv-c', perguntar)).toEqual({ ok: false });
    expect(conversationAiOf('conv-c')).toBeNull();
    expect(await ensureConversationAi('conv-c', perguntar)).toEqual({ ok: true });
    expect(perguntar).toHaveBeenCalledTimes(2);
  });

  it('desligar faz a próxima ação perguntar de novo', async () => {
    const perguntar = vi.fn().mockResolvedValue({ ok: true });
    await ensureConversationAi('conv-d', perguntar);
    deactivateConversationAi('conv-d');
    await ensureConversationAi('conv-d', perguntar);
    expect(perguntar).toHaveBeenCalledTimes(2);
  });

  it('dois cliques seguidos com a janela aberta abrem uma pergunta só', async () => {
    let responder: (a: { ok: boolean }) => void = () => {};
    const perguntar = vi.fn(() => new Promise<{ ok: boolean }>((r) => { responder = r; }));
    const primeiro = ensureConversationAi('conv-e', perguntar);
    const segundo = ensureConversationAi('conv-e', perguntar);
    responder({ ok: true });
    expect(await primeiro).toEqual({ ok: true });
    expect(await segundo).toEqual({ ok: true });
    expect(perguntar).toHaveBeenCalledTimes(1);
  });

  it('sem conversa ainda (a sessão está nascendo), pergunta sempre e não guarda nada', async () => {
    const perguntar = vi.fn().mockResolvedValue({ ok: true });
    await ensureConversationAi(null, perguntar);
    await ensureConversationAi(null, perguntar);
    expect(perguntar).toHaveBeenCalledTimes(2);
  });

  it('ativação sem modelo escolhido não inventa um: o servidor usa o padrão', async () => {
    await ensureConversationAi('conv-f', vi.fn().mockResolvedValue({ ok: true }));
    expect(await ensureConversationAi('conv-f', vi.fn())).toEqual({ ok: true });
  });
});

describe('modelo da arte da conversa', () => {
  it('trocar o modelo vale para as próximas ações, sem perguntar', async () => {
    activateConversationAi('conv-g', 'padrao');
    setConversationArtistChoice('conv-g', 'alternativo');
    const perguntar = vi.fn();
    expect(await ensureConversationAi('conv-g', perguntar)).toEqual({ ok: true, artistChoice: 'alternativo' });
    expect(perguntar).not.toHaveBeenCalled();
  });

  it('trocar o modelo de uma conversa desligada não a ativa', () => {
    setConversationArtistChoice('conv-h', 'alternativo');
    expect(conversationAiOf('conv-h')).toBeNull();
  });
});

describe('registro', () => {
  it('avisa quem acompanha a cada mudança, e para de avisar ao sair', () => {
    const ouvinte = vi.fn();
    const sair = subscribeConversationAi(ouvinte);
    activateConversationAi('conv-i');
    deactivateConversationAi('conv-i');
    expect(ouvinte).toHaveBeenCalledTimes(2);
    sair();
    activateConversationAi('conv-i');
    expect(ouvinte).toHaveBeenCalledTimes(2);
  });

  it('o snapshot muda quando a ativação muda e fica igual quando não muda', () => {
    activateConversationAi('conv-j', 'padrao');
    const antes = conversationAiSnapshot('conv-j');
    expect(conversationAiSnapshot('conv-j')).toBe(antes);
    setConversationArtistChoice('conv-j', 'alternativo');
    expect(conversationAiSnapshot('conv-j')).not.toBe(antes);
    expect(conversationAiSnapshot(null)).toBeNull();
  });

  it('valor estranho guardado vale como não ativada: na dúvida, pergunta', () => {
    expect(parseConversationAi(null)).toBeNull();
    expect(parseConversationAi('{quebrado')).toBeNull();
    expect(parseConversationAi('{"active":false}')).toBeNull();
    expect(parseConversationAi('{"active":true,"artistChoice":"gemini-ultra"}')).toEqual({});
    expect(parseConversationAi('{"active":true,"artistChoice":"padrao"}')).toEqual({ artistChoice: 'padrao' });
  });
});
