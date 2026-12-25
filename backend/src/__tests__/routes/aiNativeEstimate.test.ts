import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import request from 'supertest';
import { prismaMock } from '../helpers/client';
import { app } from '../../app';
import jwt from 'jsonwebtoken';
import { getSessionMeta } from '../../studio/sessionStore';
import { config } from '../../config';

vi.mock('jsonwebtoken', () => ({
  default: {
    verify: vi.fn(),
    sign: vi.fn(() => 'jwt'),
    JsonWebTokenError: class JsonWebTokenError extends Error {},
  },
}));

// O armazenamento de conversas já vem simulado pelo helper compartilhado (helpers/client.ts).

const generationRun = { findMany: vi.fn() };
prismaMock.generationRun = generationRun;

const get = (url: string) => request(app).get(url).set('Authorization', 'Bearer token');
const slides = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `s${i}`, goal: '', layout_type: 'x', order: i }));

// A janela de ativação da IA mostra as opções de modelo da arte e a recomendada para a peça.
describe('GET /api/ai/native/estimate: modelo da arte', () => {
  const mockedVerify = jwt.verify as unknown as Mock;
  const mockedSession = getSessionMeta as unknown as Mock;

  beforeEach(() => {
    vi.resetAllMocks();
    mockedVerify.mockReturnValue({ userId: 'u1' });
    generationRun.findMany.mockResolvedValue([]);
    mockedSession.mockResolvedValue(null);
  });

  it('sem geração no pedido, não vem bloco de modelo', async () => {
    const res = await get('/api/ai/native/estimate?features=chat');
    expect(res.status).toBe(200);
    expect(res.body.data.artist).toBeUndefined();
    expect(mockedSession).not.toHaveBeenCalled();
  });

  it('com geração, vêm as duas opções e a recomendada pelo formato que a tela informou', async () => {
    const res = await get('/api/ai/native/estimate?features=chat,pipeline&format=single');
    expect(res.status).toBe(200);
    const artist = res.body.data.artist;
    expect(artist.recommended).toBe('alternativo');
    expect(artist.selected).toBe('alternativo');
    expect(artist.locked).toBe(false);
    expect(artist.options.map((o: { choice: string }) => o.choice)).toEqual(['padrao', 'alternativo']);
    expect(artist.options[0].model).toBe(config.models.artist);
    expect(artist.options[1].model).toBe(config.models.artistAlt);
    // A janela mostra o nome do modelo, e a tela devolve só a opção.
    expect(artist.options[1].label).toBe('Gemini 4 Hydrogen');
    // A expectativa de gasto continua vindo na lista de sempre, sem valor por opção.
    expect(res.body.data.estimates.some((e: { feature: string }) => e.feature === 'pipeline')).toBe(true);
    expect(artist.options[0]).not.toHaveProperty('usd');
  });

  it('formato desconhecido é ignorado: recomenda o de sempre', async () => {
    const res = await get('/api/ai/native/estimate?features=pipeline&format=qualquer-coisa');
    expect(res.body.data.artist.recommended).toBe('padrao');
  });

  it('lê o roteiro da conversa de quem pergunta: a contagem de slides decide', async () => {
    mockedSession.mockResolvedValue({ userId: 'u1', pendingPlan: { format: 'presentation', skeleton: slides(7) } });
    const res = await get('/api/ai/native/estimate?features=chat,pipeline&sessionId=s-1&format=single');
    expect(mockedSession).toHaveBeenCalledWith('s-1');
    expect(res.body.data.artist.recommended).toBe('padrao');
    expect(res.body.data.artist.reason).toContain('7 slides');
  });

  it('conversa de outra pessoa não informa nada', async () => {
    mockedSession.mockResolvedValue({
      userId: 'outra-pessoa',
      artistChoice: 'alternativo',
      pendingStyleProof: { format: 'presentation', skeleton: slides(9) },
    });
    const res = await get('/api/ai/native/estimate?features=pipeline&sessionId=s-alheia&format=single');
    expect(res.status).toBe(200);
    const artist = res.body.data.artist;
    expect(artist.locked).toBe(false);
    expect(artist.reason).not.toContain('9 slides');
    expect(artist.recommended).toBe('alternativo'); // só o formato que a própria tela informou
  });

  it('peça parada numa pausa de retomada vem com a opção travada', async () => {
    mockedSession.mockResolvedValue({
      userId: 'u1',
      artistChoice: 'alternativo',
      pendingStyleProof: { format: 'presentation', skeleton: slides(6) },
    });
    const res = await get('/api/ai/native/estimate?features=chat,pipeline&sessionId=s-1');
    expect(res.body.data.artist).toMatchObject({ locked: true, selected: 'alternativo', recommended: 'padrao' });
  });

  it('falha ao ler a conversa não derruba a estimativa', async () => {
    mockedSession.mockRejectedValue(new Error('redis fora'));
    const res = await get('/api/ai/native/estimate?features=chat,pipeline&sessionId=s-1&format=story');
    expect(res.status).toBe(200);
    expect(res.body.data.artist.recommended).toBe('alternativo');
  });
});
