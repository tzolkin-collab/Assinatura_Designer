// Resposta DIGITADA nas pausas do pipeline, de ponta a ponta no cérebro (Gemini, Redis e WS
// simulados). Regra 3 de docs/features/06_modo_guiado_pergunta_ativa.md: quem responde
// conversando respondeu — também no roteiro, na amostra de estilo, na regra de foto real e
// nos candidatos de imagem. E dúvida não é decisão: a pausa continua aberta.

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
vi.mock('../../infra/prisma.js', () => ({ default: { post: { findFirst: vi.fn(async () => null), update: vi.fn(async () => ({})) }, brand: { findUnique: vi.fn(async () => null) } } }));
vi.mock('../../agents/tools/index.js', () => ({ executeTool: vi.fn() }));
vi.mock('../../design/postHelper.js', () => ({ mergeSlidesIntoPost: vi.fn(), persistPostContent: vi.fn() }));
vi.mock('../../design/postVersions.js', () => ({ snapshotPost: vi.fn() }));
vi.mock('../../agents/planner/index.js', () => ({ runPlanner: vi.fn() }));
vi.mock('../../agents/pipeline.js', () => ({ parseRequestedSlideCount: vi.fn(() => undefined) }));
vi.mock('../../media/imageResolver.js', () => ({ generatePhotoBuffer: vi.fn(), shouldPreferUnsplashForCost: vi.fn(async () => false) }));
vi.mock('../../agents/brain/skills.js', () => ({ brainTools: [], executeSkill: vi.fn(async () => ({ ok: true })) }));

import { initBrainHandlers } from '../../agents/brain/index';
import prisma from '../../infra/prisma.js';
import { reviewRejectionBlock } from '../../designerBrain/finalGate';
import { runPlanner } from '../../agents/planner/index';
import { setAdviceStore } from '../../studio/advice';
import { setInterruptStore } from '../../studio/interrupt';
import { createMemoryAdviceStore, createMemoryInterruptStore } from '../helpers/memoryLiveControl';

const S = 'sessao-pausa';
const texto = (t: string) => (async function* () { yield { candidates: [{ content: { parts: [{ text: t }] } }] }; });
const falha = (msg: string) => (async function* () { throw new Error(msg); });
const send = (content: string, attachments?: unknown[]) => h.handlers.get('message')!(S, 'u1', { content, attachments });
const usuarios = () => h.appended.filter((m) => m.role === 'user');
/** Texto do último turno (o do usuário) que chegou ao modelo na chamada `i`. */
const turnoAtual = (i: number): string => h.streamCalls[i]!.contents.at(-1).parts[0].text;
const ultimoEstado = () => h.wsCalls.filter((c) => c.fn === 'sessionState').at(-1)?.args[1];

const ID_DO_CARTAO = 'cartao-da-pausa';
const cartao = (question: string, labels: string[], allowFreeform = true) => ({
  id: ID_DO_CARTAO, kind: 'generic', question, allowFreeform, allowSkip: false, mode: 'manual', source: 'system',
  options: labels.map((label, i) => ({ id: `op-${i}`, label })),
});

const ROTEIRO = [{ title: 'Capa' }, { title: 'Proposta' }, { title: 'Encerramento' }];

function pausaNoRoteiro() {
  h.session.pendingPlan = {
    format: 'presentation', aspectRatio: undefined, skeleton: ROTEIRO,
    sourceCopy: 'copy oficial do cliente', brief: 'briefing original', attachmentImages: [],
  };
  h.session.activeQuestion = cartao('O roteiro está bom?', ['Aprovar roteiro e gerar', 'Ajustar o roteiro']);
}

function pausaNaAmostra() {
  h.session.pendingStyleProof = {
    format: 'presentation', aspectRatio: undefined, postId: 'post-1', skeleton: ROTEIRO,
    brief: 'briefing original', sourceCopy: undefined,
  };
  h.session.activeQuestion = cartao('Gerei o primeiro slide como amostra visual. O estilo agradou? Posso seguir por essa linha?', ['Aprovado', 'Quero mudar algo']);
}

function pausaNaFotoReal() {
  h.session.photoRule = undefined;
  h.session.messages.push({ role: 'user', content: 'quero um deck sobre a coleção de inverno', timestamp: 2 });
  h.session.pendingPhotoRule = { format: 'presentation', isProof: false, aspectRatio: undefined, imagePreference: undefined };
  h.session.activeQuestion = cartao('Antes de começar: ativo a regra de foto real para este projeto?', ['Ativar regra de foto real'], false);
}

function pausaNasImagens() {
  h.session.pendingImageCandidates = {
    format: 'presentation', aspectRatio: undefined, postId: 'post-1', enrichedSkeleton: ROTEIRO,
    candidates: [{ slideIndex: 1, assetUrl: 'https://r2/a.jpg', assetName: 'a.jpg' }],
    brief: 'briefing original', sourceCopy: undefined,
  };
  h.session.activeQuestion = cartao('Achei uma foto na biblioteca da marca que talvez sirva. Quer usar essa ou prefere que eu gere uma nova?', ['Usar as fotos da biblioteca', 'Gerar novas fotos'], false);
}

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

describe('roteiro: a aprovação digitada vale', () => {
  it('"sim, pode seguir" gera o deck com o roteiro exato que estava na tela, sem passar pelo modelo', async () => {
    pausaNoRoteiro();
    await send('sim, pode seguir');

    expect(h.streamCalls).toHaveLength(0);
    expect(h.enqueued).toHaveLength(1);
    expect(h.enqueued[0]).toMatchObject({ brief: 'briefing original', approvedSkeleton: ROTEIRO, sourceCopy: 'copy oficial do cliente' });
    expect(h.session.pendingPlan).toBeNull();
    expect(h.session.activeQuestion).toBeNull();
    expect(h.session.lastApprovedSkeleton).toEqual(ROTEIRO);
  });

  it.each(['Aprovar roteiro e gerar', 'aprovado', 'pode gerar', 'manda ver', 'Perfeito, pode gerar.'])(
    'o que já aprovava antes continua aprovando: "%s"', async (frase) => {
      pausaNoRoteiro();
      await send(frase);
      expect(h.enqueued).toHaveLength(1);
      expect(h.streamCalls).toHaveLength(0);
    });

  it('a bolha fica no chat, marcada como resposta de controle (fora do briefing das próximas gerações)', async () => {
    pausaNoRoteiro();
    await send('tá ótimo, pode gerar');
    expect(usuarios()).toEqual([expect.objectContaining({ content: 'tá ótimo, pode gerar', pauseReply: true })]);
  });

  it('"sim, mas troca o slide 2" NÃO gera: o roteiro morre e o modelo recebe o contexto da pausa', async () => {
    pausaNoRoteiro();
    h.streams.push(texto('Claro, troco o slide 2. [DISPATCH:presentation]'));
    await send('sim, mas troca o slide 2 por um de depoimentos');

    // Nada foi gerado com o roteiro antigo.
    expect(h.enqueued.every((job) => job.approvedSkeleton !== ROTEIRO)).toBe(true);
    expect(h.streamCalls).toHaveLength(1);
    expect(turnoAtual(0)).toContain('[CONTEXTO DO SISTEMA]');
    expect(turnoAtual(0)).toContain('roteiro proposto');
    expect(turnoAtual(0)).toContain('NÃO é uma aprovação');
    expect(turnoAtual(0)).toContain('[MENSAGEM DO USUÁRIO]\nsim, mas troca o slide 2 por um de depoimentos');
    expect(usuarios()[0].pauseReply).toBeUndefined();
  });

  it('"sim" com anexo não aprova: quem manda arquivo traz material novo', async () => {
    pausaNoRoteiro();
    h.streams.push(texto('Recebi a imagem. O que faço com ela?'));
    await send('sim', [{ name: 'foto.png', mimeType: 'image/png', dataBase64: 'AAAA' }]);
    expect(h.enqueued).toHaveLength(0);
    expect(h.session.pendingPlan).toBeNull();
  });
});

describe('roteiro: dúvida não é decisão', () => {
  it('a pessoa pergunta, o modelo responde e o MESMO cartão segue na tela com o mesmo roteiro', async () => {
    pausaNoRoteiro();
    h.streams.push(texto('São 3 slides: capa, proposta e encerramento.'));
    await send('quantos slides são?');

    expect(h.enqueued).toHaveLength(0);
    expect(h.session.pendingPlan).toMatchObject({ skeleton: ROTEIRO, brief: 'briefing original' });
    expect(h.session.activeQuestion).toMatchObject({ id: ID_DO_CARTAO, question: 'O roteiro está bom?' });
    // Pergunta gravada é pergunta mostrada: o estado que fecha o turno leva o cartão.
    expect(ultimoEstado().activeQuestion).toMatchObject({ id: ID_DO_CARTAO });
    expect(turnoAtual(0)).toContain('Em vez de decidir');
    expect(turnoAtual(0)).toContain('A decisão continua aberta');
  });

  it('depois da dúvida respondida, "pode gerar" aprova o roteiro original — sem replanejar nem perguntar de novo', async () => {
    pausaNoRoteiro();
    h.streams.push(texto('São 3 slides.'));
    await send('quantos slides são?');
    await send('ok, pode gerar');

    expect(h.streamCalls).toHaveLength(1);
    expect(h.enqueued).toHaveLength(1);
    expect(h.enqueued[0]).toMatchObject({ approvedSkeleton: ROTEIRO, brief: 'briefing original' });
    expect(h.session.activeQuestion).toBeNull();
  });

  it('uma [QUESTION] do modelo nesse turno não toma o lugar do cartão nem gasta o teto de perguntas', async () => {
    pausaNoRoteiro();
    h.streams.push(texto('São 3 slides. [QUESTION: {"q": "Qual o estilo visual?", "options": ["Minimalista", "Vibrante"]}]'));
    await send('quantos slides são?');

    expect(h.session.activeQuestion).toMatchObject({ id: ID_DO_CARTAO, source: 'system' });
    expect(h.session.modelQuestionCount).toBe(0);
  });

  it('se o modelo age ([DISPATCH]), a pausa antiga é descartada inteira: nunca fica pausa viva sem cartão', async () => {
    pausaNoRoteiro();
    h.streams.push(texto('Entendi, vou refazer com outro recorte. [DISPATCH:carousel]'));
    await send('e se fosse um carrossel?');

    expect(h.session.pendingPlan).toBeNull();
    expect(h.enqueued).toHaveLength(1);
    expect(h.enqueued[0].format).toBe('carousel');
    expect(h.enqueued[0].approvedSkeleton).toBeUndefined();
  });

  it('se o modelo falha, o erro aparece e o cartão volta para a tela (ele continua gravado)', async () => {
    pausaNoRoteiro();
    h.streams.push(falha('503'));
    await send('quantos slides são?');

    expect(h.wsCalls.some((c) => c.fn === 'error')).toBe(true);
    expect(h.session.pendingPlan).toMatchObject({ skeleton: ROTEIRO });
    expect(h.session.activeQuestion).toMatchObject({ id: ID_DO_CARTAO });
    expect(ultimoEstado().activeQuestion).toMatchObject({ id: ID_DO_CARTAO });
  });
});

describe('amostra de estilo', () => {
  it('"gostei, pode seguir" retoma a geração do restante', async () => {
    pausaNaAmostra();
    await send('gostei, pode seguir');

    expect(h.streamCalls).toHaveLength(0);
    expect(h.enqueued).toHaveLength(1);
    expect(h.enqueued[0]).toMatchObject({ resumeFromStyleProof: true, postId: 'post-1', approvedSkeleton: ROTEIRO });
    expect(h.session.pendingStyleProof).toBeNull();
  });

  it('"deixa mais escuro" não aprova: a amostra morre e o modelo sabe do que se trata', async () => {
    pausaNaAmostra();
    h.streams.push(texto('Certo, escureço a paleta.'));
    await send('deixa mais escuro');

    expect(h.enqueued).toHaveLength(0);
    expect(h.session.pendingStyleProof).toBeNull();
    expect(turnoAtual(0)).toContain('amostra de estilo');
    expect(turnoAtual(0)).toContain('NÃO é uma aprovação');
  });
});

describe('regra de foto real', () => {
  it('"pode ativar" liga a regra e segue com a geração pedida; a resposta não entra no briefing', async () => {
    pausaNaFotoReal();
    await send('pode ativar');

    expect(h.streamCalls).toHaveLength(0);
    expect(h.session.photoRule).toBe('on');
    expect(h.session.pendingPhotoRule).toBeNull();
    expect(h.enqueued).toHaveLength(1);
    expect(h.enqueued[0].brief).toContain('coleção de inverno');
    expect(h.enqueued[0].brief).not.toContain('pode ativar');
  });

  it('"o que é essa regra?" mantém a pausa: o modelo explica e a geração continua guardada', async () => {
    pausaNaFotoReal();
    h.streams.push(texto('É a regra de usar só as fotografias reais que você forneceu.'));
    await send('o que é essa regra?');

    expect(h.enqueued).toHaveLength(0);
    expect(h.session.photoRule).not.toBe('on');
    expect(h.session.pendingPhotoRule).toMatchObject({ format: 'presentation' });
    expect(h.session.activeQuestion).toMatchObject({ id: ID_DO_CARTAO });
    expect(turnoAtual(0)).toContain('regra de foto real');
    expect(turnoAtual(0)).toContain('A geração pedida ainda NÃO começou');
  });

  // Visto em produção (03/12): o "Não" digitado derrubava a pausa, a geração pedida sumia, o
  // modelo dizia "não disparei" e o cartão voltava no pedido seguinte. A regra é obrigatória:
  // recusá-la não abre outro caminho, então a pausa fica e o modelo explica o que ela proíbe.
  it.each(['não', 'não quero essa regra', 'Eu permito gerar eu só não quero ativar a regra de não poder gerar'])(
    '"%s" mantém a pausa e a geração pedida: o modelo explica que a regra só proíbe foto inventada', async (frase) => {
      pausaNaFotoReal();
      h.streams.push(texto('A regra vale para todo projeto e só proíbe inventar fotografia.'));
      await send(frase);

      expect(h.enqueued).toHaveLength(0);
      expect(h.session.photoRule).not.toBe('on');
      expect(h.session.pendingPhotoRule).toMatchObject({ format: 'presentation' });
      expect(h.session.activeQuestion).toMatchObject({ id: ID_DO_CARTAO });
      expect(turnoAtual(0)).toContain('formas, elementos gráficos e desenho vetorial continuam liberados');
      expect(turnoAtual(0)).toContain('Não prometa desligar a regra');
    });

  it('depois do "não" explicado, "sim" gera o pedido original, sem ela ter de pedir de novo', async () => {
    pausaNaFotoReal();
    h.streams.push(texto('A regra só proíbe inventar fotografia.'));
    await send('não');
    await send('sim');

    expect(h.session.photoRule).toBe('on');
    expect(h.session.pendingPhotoRule).toBeNull();
    expect(h.enqueued).toHaveLength(1);
  });

  it('"não, muda o slide 2" pede outra coisa: a pausa morre e o modelo recebe a pergunta que ela estava vendo', async () => {
    pausaNaFotoReal();
    h.streams.push(texto('Certo, ajusto o slide 2.'));
    await send('não, muda o slide 2');

    expect(h.enqueued).toHaveLength(0);
    expect(h.session.pendingPhotoRule).toBeNull();
    expect(h.session.activeQuestion).toBeNull();
    expect(turnoAtual(0)).toContain('regra de foto real');
    expect(turnoAtual(0)).toContain('NÃO é uma aprovação');
  });
});

describe('candidatos de imagem (a peça já está pela metade)', () => {
  it('"usa as da biblioteca" retoma reaproveitando as fotos sugeridas', async () => {
    pausaNasImagens();
    await send('usa as da biblioteca');

    expect(h.streamCalls).toHaveLength(0);
    expect(h.enqueued).toHaveLength(1);
    expect(h.enqueued[0]).toMatchObject({ resumeFromImageApproval: true, postId: 'post-1', imageCandidateDecision: { decision: 'accept' } });
    expect(h.session.pendingImageCandidates).toBeNull();
  });

  it('"prefiro que gere novas" retoma gerando fotos novas', async () => {
    pausaNasImagens();
    await send('prefiro que gere novas');
    expect(h.enqueued[0]).toMatchObject({ resumeFromImageApproval: true, imageCandidateDecision: { decision: 'regenerate' } });
  });

  it('os rótulos dos botões continuam valendo', async () => {
    pausaNasImagens();
    await send('Gerar novas fotos');
    expect(h.enqueued[0]).toMatchObject({ imageCandidateDecision: { decision: 'regenerate' } });
  });

  it('"sim" não escolhe entre dois caminhos: a pausa fica, o modelo pede a escolha e nada se perde', async () => {
    pausaNasImagens();
    h.streams.push(texto('Uso as da biblioteca ou gero novas?'));
    await send('sim');

    expect(h.enqueued).toHaveLength(0);
    expect(h.session.pendingImageCandidates).toMatchObject({ postId: 'post-1' });
    expect(h.session.activeQuestion).toMatchObject({ id: ID_DO_CARTAO });
    expect(turnoAtual(0)).toContain('fotos sugeridas da biblioteca');
  });

  it('"cancela" encerra a pausa', async () => {
    pausaNasImagens();
    h.streams.push(texto('Tudo bem, parei por aqui.'));
    await send('cancela');

    expect(h.enqueued).toHaveLength(0);
    expect(h.session.pendingImageCandidates).toBeNull();
    expect(h.session.activeQuestion).toBeNull();
  });
});

describe('fora de pausa nada muda', () => {
  it('"sim" numa conversa sem pausa vai para o modelo como qualquer mensagem, sem marca de controle', async () => {
    h.streams.push(texto('Oi! O que vamos criar?'));
    await send('sim');
    expect(h.streamCalls).toHaveLength(1);
    expect(turnoAtual(0)).not.toContain('[CONTEXTO DO SISTEMA]');
    expect(usuarios()[0].pauseReply).toBeUndefined();
  });
});

// ── A resposta digitada só conta se CHEGAR ───────────────────────────────────────
// A tela decide o que o Enter faz pelo estado "ocupado" (frontend/src/lib/studio/advice.ts,
// isSessionBusy): "respondendo" OU workerStatus 'running'. "Respondendo" liga a cada
// agent:token e só desliga em agent:end / job:error (frontend/src/hooks/useStudioWs.ts);
// session:state não mexe nele. Ocupada, o Enter manda ORIENTAÇÃO, e orientação sem geração
// rodando volta para o campo (advice.expired, motivo idle): nunca chega a handleUserMessage.
// Estes testes leem os eventos na ordem em que o servidor os emitiu, como a tela lê.

function telaRespondendo(): boolean {
  let respondendo = false;
  for (const c of h.wsCalls) {
    if (c.fn === 'token') respondendo = true;
    else if (c.fn === 'end' || c.fn === 'error') respondendo = false;
  }
  return respondendo;
}
const telaOcupada = () => telaRespondendo() || ultimoEstado()?.workerStatus === 'running';
const servidorDisse = (trecho: string) =>
  h.wsCalls.some((c) => c.fn === 'token' && String(c.args[1]).includes(trecho));

const COPY_OFICIAL = Array.from({ length: 12 }, (_, i) =>
  'Slide ' + (i + 1) + ': texto aprovado pelo cliente para esta lâmina da apresentação.').join('\n');
const ROTEIRO_PLANEJADO = [
  { order: 1, title: 'Capa', layout_type: 'cover', copy: 'Texto da capa' },
  { order: 2, title: 'Proposta', layout_type: 'content', copy: 'Texto da proposta' },
];

function conversaComCopy() {
  h.session.messages.push({
    role: 'user', content: 'monta a apresentação com esta copy', timestamp: 2,
    attachments: [{ name: 'copy.txt', mimeType: 'text/plain', textContent: COPY_OFICIAL }],
  });
}

describe('a tela não fica presa em "ocupado" depois de o servidor falar fora do turno', () => {
  it('pausa do roteiro: o roteiro é narrado, o cartão abre e o Enter volta a mandar mensagem', async () => {
    conversaComCopy();
    vi.mocked(runPlanner).mockResolvedValueOnce(ROTEIRO_PLANEJADO as any);
    h.streams.push(texto('Vou montar. [DISPATCH:presentation]'));
    await send('pode montar');

    expect(h.session.pendingPlan?.skeleton).toEqual(ROTEIRO_PLANEJADO);
    expect(ultimoEstado().activeQuestion).toMatchObject({ source: 'system', question: 'O roteiro está bom?' });
    expect(servidorDisse('Roteiro proposto')).toBe(true);
    expect(telaOcupada()).toBe(false);
  });

  it('e a resposta digitada nessa pausa aprova o roteiro: da abertura da pausa ao despacho', async () => {
    conversaComCopy();
    vi.mocked(runPlanner).mockResolvedValueOnce(ROTEIRO_PLANEJADO as any);
    h.streams.push(texto('Vou montar. [DISPATCH:presentation]'));
    await send('pode montar');
    await send('pode gerar');

    expect(h.enqueued).toHaveLength(1);
    expect(h.enqueued[0].approvedSkeleton).toEqual(ROTEIRO_PLANEJADO);
    expect(h.streamCalls).toHaveLength(1); // a aprovação não passou pelo modelo
  });

  it('modo automático: narra, despacha e a tela fica ocupada só porque a geração está rodando', async () => {
    h.session.reviewMode = 'auto';
    conversaComCopy();
    vi.mocked(runPlanner).mockResolvedValueOnce(ROTEIRO_PLANEJADO as any);
    h.streams.push(texto('[DISPATCH:presentation]'));
    await send('pode montar');

    expect(h.enqueued).toHaveLength(1);
    expect(servidorDisse('aprovado automaticamente')).toBe(true);
    expect(telaRespondendo()).toBe(false);
    expect(ultimoEstado().workerStatus).toBe('running');
  });

  it('pedido de ajuste sem arte nenhuma: o aviso do servidor não trava o campo', async () => {
    h.streams.push(texto('Ajustando. [EDIT:{"edits":[{"index":0,"instruction":"troca o título"}]}]'));
    await send('troca o título do primeiro slide');

    expect(servidorDisse('Ainda não há nenhuma arte')).toBe(true);
    expect(telaOcupada()).toBe(false);
  });

  it('"Parar geração": a confirmação do servidor não trava o campo', async () => {
    h.session.workerStatus = 'running';
    await h.handlers.get('generation:cancel')!(S, 'u1', {});

    expect(servidorDisse('Geração interrompida')).toBe(true);
    expect(telaOcupada()).toBe(false);
  });

  it('"Aprovar" o resultado: a confirmação do servidor não trava o campo', async () => {
    await h.handlers.get('review:approve')!(S, 'u1', {});

    expect(servidorDisse('aprovado e está na galeria')).toBe(true);
    expect(telaOcupada()).toBe(false);
  });

  it('"Aprovar" uma peça que o revisor reprovou: a reprovação sai da porta e o rascunho vira pronto', async () => {
    const reprovacao = reviewRejectionBlock(45, [{ severity: 'critical', slideIndex: 2 }]);
    const pendenciaDeTexto = 'Há texto em revisão na copy.';
    const gate = { blocking: [reprovacao, pendenciaDeTexto], notes: [] };
    vi.mocked(prisma.post.findFirst).mockResolvedValueOnce(
      { id: 'post-9', status: 'DRAFT', content: { kind: 'html-design', sessionId: S, finalGate: gate } } as never,
    );
    h.session.currentDesign = [{ kind: 'html-design', finalGate: gate }];

    await h.handlers.get('review:approve')!(S, 'u1', {});

    expect(prisma.post.update).toHaveBeenCalledWith({
      where: { id: 'post-9' },
      data: {
        status: 'READY',
        content: { kind: 'html-design', sessionId: S, finalGate: { blocking: [pendenciaDeTexto], notes: [] } },
      },
    });
    expect(h.session.currentDesign[0].finalGate).toEqual({ blocking: [pendenciaDeTexto], notes: [] });
  });

  it('"Aprovar" sem reprovação gravada não regrava o post', async () => {
    vi.mocked(prisma.post.update).mockClear();
    vi.mocked(prisma.post.findFirst).mockResolvedValueOnce(
      { id: 'post-9', status: 'READY', content: { kind: 'html-design', sessionId: S } } as never,
    );

    await h.handlers.get('review:approve')!(S, 'u1', {});

    expect(prisma.post.update).not.toHaveBeenCalled();
  });

  it('"Aprovar" a sessão de outra pessoa não mexe no post', async () => {
    vi.mocked(prisma.post.findFirst).mockClear();
    await h.handlers.get('review:approve')!(S, 'intrusa', {});

    expect(prisma.post.findFirst).not.toHaveBeenCalled();
    expect(servidorDisse('aprovado e está na galeria')).toBe(false);
  });

  it('pausa da foto real: o cartão abre sem fala do servidor e o Enter manda mensagem', async () => {
    h.session.photoRule = undefined;
    h.streams.push(texto('Vou gerar. [DISPATCH:presentation]'));
    await send('quero um deck sobre a coleção de inverno');

    expect(h.session.pendingPhotoRule).toBeTruthy();
    expect(ultimoEstado().activeQuestion).toMatchObject({ source: 'system' });
    expect(telaOcupada()).toBe(false);
  });

  it('roteiro aprovado digitando: a tela fica ocupada só pela geração, que é quem abre as pausas seguintes', async () => {
    pausaNoRoteiro();
    await send('pode gerar');

    expect(h.enqueued).toHaveLength(1);
    expect(telaRespondendo()).toBe(false);
    expect(ultimoEstado().workerStatus).toBe('running');
  });

  it('a fala do MODELO continua sendo fechada uma vez só, no fim do turno', async () => {
    h.streams.push(texto('Oi! O que vamos criar?'));
    await send('oi');

    expect(h.wsCalls.filter((c) => c.fn === 'end')).toHaveLength(1);
    expect(telaOcupada()).toBe(false);
  });
});
