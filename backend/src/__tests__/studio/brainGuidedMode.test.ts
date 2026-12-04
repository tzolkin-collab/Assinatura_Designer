// Modo guiado e pergunta ativa, de ponta a ponta no cérebro (Gemini, Redis e WS simulados).
// Cada teste é uma regra de docs/features/06_modo_guiado_pergunta_ativa.md, e os três
// primeiros reproduzem os sintomas reportados em uso real: a resposta dada no chat não
// contava, a pergunta voltava como pop-up e o modelo não lembrava do que tinha perguntado.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => {
  class GenerationAbortedError extends Error {
    constructor() { super('Interrompido a pedido do usuário.'); this.name = 'GenerationAbortedError'; }
  }
  return {
    GenerationAbortedError,
    session: {} as Record<string, any>,
    wsCalls: [] as Array<{ fn: string; args: any[] }>,
    handlers: new Map<string, (sessionId: string, userId: string | undefined, data: unknown) => Promise<void>>(),
    streamCalls: [] as Array<{ contents: any[]; systemInstruction: string }>,
    streams: [] as Array<() => AsyncGenerator<any>>,
    enqueued: [] as any[],
    appended: [] as any[],
  };
});

vi.mock('../../studio/sessionStore.js', () => ({
  getSession: vi.fn(async () => ({ ...h.session, messages: [...h.session.messages] })),
  getSessionMeta: vi.fn(async () => { const { messages: _m, currentDesign: _d, ...meta } = h.session; return { ...meta }; }),
  updateSession: vi.fn(async (_id: string, patch: Record<string, any>) => { Object.assign(h.session, patch); }),
  appendMessage: vi.fn(async (_id: string, msg: any) => { h.session.messages.push(msg); h.appended.push(msg); }),
  getRecentSession: vi.fn(async () => ({ ...h.session, messages: [...h.session.messages] })),
  createSession: vi.fn(async () => h.session),
}));
vi.mock('../../brand/memoryStore.js', () => ({ touchRecentBrand: vi.fn(async () => {}) }));
vi.mock('../../infra/websocket.js', () => {
  const rec = (fn: string) => (...args: any[]) => { h.wsCalls.push({ fn, args }); };
  return {
    ws: {
      emit: rec('emit'), token: rec('token'), end: rec('end'), error: rec('error'),
      progress: rec('progress'), sessionState: rec('sessionState'), designSlide: rec('designSlide'),
    },
    onWsMessage: (type: string, fn: any) => h.handlers.set(type, fn),
  };
});
vi.mock('../../ai/geminiRetry.js', () => ({
  GenerationAbortedError: h.GenerationAbortedError,
  humanizeGeminiError: (e: unknown) => `humanizado: ${e instanceof Error ? e.message : String(e)}`,
  generateWithRetry: vi.fn(),
  generateStreamWithRetry: vi.fn(async (_ai: unknown, params: any) => {
    // Cópia: o brain reusa (e altera) o mesmo array de `contents` nos passos seguintes.
    h.streamCalls.push({ contents: JSON.parse(JSON.stringify(params.contents)), systemInstruction: params.config.systemInstruction });
    const make = h.streams.shift();
    if (!make) throw new Error('stream não previsto no teste');
    return make();
  }),
}));
vi.mock('../../infra/queue.js', () => ({ enqueuePipeline: vi.fn(async (p: any) => { h.enqueued.push(p); }) }));
vi.mock('../../infra/r2.js', () => ({ uploadFileToR2: vi.fn(async () => 'https://r2/x.png') }));
vi.mock('../../infra/prisma.js', () => ({ default: { post: { findFirst: vi.fn(async () => null) }, brand: { findUnique: vi.fn(async () => null) } } }));
vi.mock('../../agents/tools/index.js', () => ({ executeTool: vi.fn() }));
vi.mock('../../design/postHelper.js', () => ({ mergeSlidesIntoPost: vi.fn(), persistPostContent: vi.fn() }));
vi.mock('../../design/postVersions.js', () => ({ snapshotPost: vi.fn() }));
vi.mock('../../agents/planner/index.js', () => ({ runPlanner: vi.fn() }));
vi.mock('../../agents/pipeline.js', () => ({ parseRequestedSlideCount: vi.fn(() => undefined) }));
vi.mock('../../media/imageResolver.js', () => ({ generatePhotoBuffer: vi.fn(), shouldPreferUnsplashForCost: vi.fn(async () => false) }));
vi.mock('../../agents/brain/skills.js', () => ({ brainTools: [], executeSkill: vi.fn(async () => ({ ok: true })) }));

import { initBrainHandlers } from '../../agents/brain/index';
import { setAdviceStore } from '../../studio/advice';
import { setInterruptStore } from '../../studio/interrupt';
import { createMemoryAdviceStore, createMemoryInterruptStore } from '../helpers/memoryLiveControl';

const S = 'sessao-guiada';
const texto = (t: string) => (async function* () { yield { candidates: [{ content: { parts: [{ text: t }] } }] }; });
const send = (content: string) => h.handlers.get('message')!(S, 'u1', { content });
const answer = (data: unknown) => h.handlers.get('question:answer')!(S, 'u1', data);
const assistentes = () => h.appended.filter((m) => m.role === 'assistant');
const usuarios = () => h.appended.filter((m) => m.role === 'user');
/** Texto do último turno (o do usuário) que chegou ao modelo na chamada `i`. */
const turnoAtual = (i: number): string => h.streamCalls[i]!.contents.at(-1).parts[0].text;

const ESTILO = '[QUESTION: {"q": "Qual o estilo visual?", "options": ["Minimalista", "Vibrante"]}]';
const DESTINO = '[QUESTION: {"q": "Para onde vai exportar a peça?", "options": ["Link no Designer", "Canva"]}]';
const OBJETIVO = '[QUESTION: {"q": "Qual o objetivo do deck?", "options": ["Proposta comercial", "Aula"]}]';

beforeEach(() => {
  h.session = {
    id: S, userId: 'u1', brandSlug: 'marca', phase: 'listening', workerStatus: 'idle', reviewMode: 'manual',
    activeQuestion: null, answeredQuestions: [], modelQuestionCount: 0,
    currentDesign: [], progress: 0, progressLabel: '', photoRule: 'on',
    messages: [{ role: 'system', content: 'Contexto da marca:\nMarca X', timestamp: 1 }],
  };
  h.wsCalls.length = 0;
  h.handlers.clear();
  h.streamCalls.length = 0;
  h.streams.length = 0;
  h.enqueued.length = 0;
  h.appended.length = 0;
  setAdviceStore(createMemoryAdviceStore());
  setInterruptStore(createMemoryInterruptStore());
  initBrainHandlers();
});

describe('sintoma 1: a resposta dada no chat conta', () => {
  it('mensagem digitada normalmente fecha a pergunta ativa e fica registrada como a decisão', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');
    expect(h.session.activeQuestion).toMatchObject({ question: 'Qual o estilo visual?', source: 'model' });

    h.streams.push(texto('Combinado, sigo minimalista.'));
    await send('minimalista, por favor');

    expect(h.session.activeQuestion).toBeNull();
    expect(h.session.answeredQuestions).toEqual([
      expect.objectContaining({ question: 'Qual o estilo visual?', answer: 'minimalista, por favor' }),
    ]);
  });

  it('o clique na opção, o texto livre e o "pular" valem igual, e a bolha guarda só o que a pessoa disse', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');
    h.streams.push(texto(DESTINO));
    await answer({ optionLabel: 'Minimalista' });
    h.streams.push(texto('Certo.'));
    await answer({ freeform: 'vai para o Canva' });

    expect(h.session.answeredQuestions.map((a: { answer: string }) => a.answer)).toEqual(['Minimalista', 'vai para o Canva']);
    // Antes o servidor persistia 'Em resposta à pergunta "...": x' e a bolha mudava na reidratação.
    expect(usuarios().map((m) => m.content)).toEqual(['quero um carrossel', 'Minimalista', 'vai para o Canva']);
  });
});

describe('sintoma 2: a pergunta respondida não volta', () => {
  it('se o modelo repete a pergunta, o servidor descarta: nenhum cartão novo', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');
    const primeiroId = h.session.activeQuestion.id;

    // O modelo insiste na MESMA pergunta (era o que acontecia: uuid novo → pop-up de novo).
    h.streams.push(texto(ESTILO));
    await send('minimalista');

    expect(h.session.activeQuestion).toBeNull();
    const ultimoEstado = h.wsCalls.filter((c) => c.fn === 'sessionState').at(-1)!.args[1];
    expect(ultimoEstado.activeQuestion).toBeNull();
    expect(primeiroId).toBeTruthy();
  });

  it('a mesma dúvida com outras palavras também é descartada', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');
    h.streams.push(texto('[QUESTION: {"q": "Qual estilo visual você prefere?", "options": ["Clean", "Ousado"]}]'));
    await send('minimalista');

    expect(h.session.activeQuestion).toBeNull();
  });

  it('pergunta de OUTRO assunto continua passando', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');
    h.streams.push(texto(DESTINO));
    await send('minimalista');

    expect(h.session.activeQuestion).toMatchObject({ question: 'Para onde vai exportar a peça?' });
  });

  it('teto: a terceira pergunta do modelo na conversa não aparece', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero uma apresentação');
    h.streams.push(texto(DESTINO));
    await send('minimalista');
    h.streams.push(texto(OBJETIVO));
    await send('canva');

    expect(h.session.modelQuestionCount).toBe(2);
    expect(h.session.activeQuestion).toBeNull();
  });

  it('"pular" encerra as perguntas do modelo nesta conversa', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');
    h.streams.push(texto(DESTINO));
    await answer({ skipped: true });

    expect(h.session.activeQuestion).toBeNull();
    expect(usuarios().at(-1)!.content).toBe('Pode pular e decidir no modo automático.');
  });

  it('não pergunta depois de já existir peça, nem no modo automático', async () => {
    h.session.currentDesign = [{ kind: 'html-design', slides: [{}] }];
    h.streams.push(texto(ESTILO));
    await send('muda o título');
    expect(h.session.activeQuestion).toBeNull();

    h.session.currentDesign = [];
    h.session.reviewMode = 'auto';
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');
    expect(h.session.activeQuestion).toBeNull();
  });
});

describe('sintoma 3: o modelo recebe o fio da conversa', () => {
  it('resposta que era SÓ a tag não vira mensagem vazia: o histórico guarda a pergunta feita', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');

    expect(assistentes()).toHaveLength(1);
    expect(assistentes()[0]!.content).toBe('Qual o estilo visual?\n\nOpções: Minimalista · Vibrante');

    h.streams.push(texto('ok'));
    await answer({ optionLabel: 'Minimalista' });

    const contents = h.streamCalls[1]!.contents;
    // Nenhuma parte de texto vazia vai ao modelo (antes: {role:'model',parts:[{text:''}]}).
    for (const c of contents) for (const p of c.parts) expect(p.text).not.toBe('');
    expect(contents[1]).toEqual({ role: 'model', parts: [{ text: 'Qual o estilo visual?\n\nOpções: Minimalista · Vibrante' }] });
  });

  it('quando o modelo já escreveu a pergunta em prosa, ela fica como ele escreveu (sem duplicar)', async () => {
    h.streams.push(texto(`Legal! Qual direção você prefere?\n\n${ESTILO}`));
    await send('quero um carrossel');

    expect(assistentes()[0]!.content).toBe('Legal! Qual direção você prefere?');
  });

  it('a resposta chega ligada à pergunta, só no turno do modelo', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');
    h.streams.push(texto('ok'));
    await answer({ optionLabel: 'Minimalista' });

    expect(turnoAtual(1)).toContain('[CONTEXTO DO SISTEMA]');
    expect(turnoAtual(1)).toContain('resposta à pergunta ativa "Qual o estilo visual?"');
    expect(turnoAtual(1)).toContain('[MENSAGEM DO USUÁRIO]\nMinimalista');
    // O que fica no chat é só o que a pessoa disse.
    expect(usuarios().at(-1)!.content).toBe('Minimalista');
  });

  it('toda chamada seguinte leva o bloco "Já decidido nesta conversa"', async () => {
    h.streams.push(texto(ESTILO));
    await send('quero um carrossel');
    // O texto das regras cita o bloco pelo nome; o BLOCO (com título) só existe havendo decisão.
    expect(h.streamCalls[0]!.systemInstruction).not.toContain('## Já decidido nesta conversa');

    h.streams.push(texto('ok'));
    await answer({ optionLabel: 'Minimalista' });
    h.streams.push(texto('ok de novo'));
    await send('e põe o logo no canto');

    for (const i of [1, 2]) {
      expect(h.streamCalls[i]!.systemInstruction).toContain('## Já decidido nesta conversa');
      expect(h.streamCalls[i]!.systemInstruction).toContain('- Qual o estilo visual? → **Minimalista**');
    }
    // Sem pergunta ativa, mensagem normal não ganha nota de sistema.
    expect(turnoAtual(2)).not.toContain('[CONTEXTO DO SISTEMA]');
  });

  it('resposta vazia sem pergunta (só um [DISPATCH]) não entra no histórico', async () => {
    h.streams.push(texto('[DISPATCH:carousel]'));
    await send('cria o carrossel');

    expect(assistentes()).toHaveLength(0);
    expect(h.enqueued).toHaveLength(1);
  });
});

describe('perguntas do sistema ficam fora do registro e do teto', () => {
  it('responder a uma pausa do pipeline não cria decisão nem nota para o modelo', async () => {
    h.session.activeQuestion = {
      id: 'sys', kind: 'image-candidates', question: 'Achei uma foto na biblioteca que talvez sirva. Quer usar essa?', source: 'system',
      options: [{ id: 'a', label: 'Usar as fotos da biblioteca' }], allowFreeform: false, allowSkip: false, mode: 'manual',
    };
    h.streams.push(texto('Sem problema, me diga o que prefere.'));
    await send('deixa eu ver com calma');

    expect(h.session.activeQuestion).toBeNull();
    expect(h.session.answeredQuestions).toEqual([]);
    expect(turnoAtual(0)).not.toContain('[CONTEXTO DO SISTEMA]');
  });
});
