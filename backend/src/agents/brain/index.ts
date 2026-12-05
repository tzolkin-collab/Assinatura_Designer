import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import { config } from '../../config.js';
import { getGeminiClient } from '../../ai/geminiClient.js';
import { resolveLibraryBrandIds } from '../../brand/libraryBrands.js';
import {
  getSession,
  updateSession,
  appendMessage,
  getRecentSession,
  createSession,
  type ChatAttachment,
  type ChatMessage,
  type FabricaSession,
} from '../../studio/sessionStore.js';
import { touchRecentBrand } from '../../brand/memoryStore.js';
import { isActiveGenerationPhase } from '../../studio/sessionState.js';
import type { AnsweredQuestion, FabricaQuestion, PresentationConfig, ReviewMode } from '../../studio/sessionState.js';
import {
  admitModelQuestion,
  answerNoteForModel,
  answeredQuestionsBlock,
  questionAsHistoryText,
  recordAnswer,
  MAX_MODEL_QUESTIONS,
} from '../../studio/questionLedger.js';
import { ws, onWsMessage, type WsAttachment } from '../../infra/websocket.js';
import { generateStreamWithRetry, generateWithRetry, humanizeGeminiError, GenerationAbortedError } from '../../ai/geminiRetry.js';
import { consumePendingAdvice, expirePendingAdvice, brainAdviceBlock, listAdvice, pruneAdvice, ADVICE_SCOPE_CHAT, type AdviceItem } from '../../studio/advice.js';
import { beginBrainTurn } from './turnRegistry.js';
import { initAdviceHandlers, isSessionBusy, settleAdviceAfterBrainTurn } from './adviceHandlers.js';
import { extractJsonObject } from '../../infra/jsonHelper.js';
import { editHtmlSlide, type HtmlDesignSlide } from '../../design/htmlDesign.js';
import { enqueuePipeline } from '../../infra/queue.js';
import { artistModelFor } from '../../ai/artistModel.js';
import { uploadFileToR2 } from '../../infra/r2.js';
import { buildMessageParts } from '../../studio/chatMessageParts.js';
import { classifyImageChoice, classifyPauseReply, pauseNoteForModel, type PauseKind } from '../../studio/pauseReply.js';
import { uploadChatAttachments, stripUploadedBase64 } from '../../studio/chatAttachments.js';
import { buildBrainSystemPrompt } from './prompts.js';
import { parseFontRefs } from '../../brand/customFonts.js';
import { COPY_MIN_CHARS, dropStrayTagFragments, isPastedCopy } from './chatInput.js';
import { BRIEF_MESSAGE_SEPARATOR, briefForBrain, clearReviewRejection, isBrainActiveForBrand, parseCopyBlocks } from '../../designerBrain/index.js';
import prisma from '../../infra/prisma.js';
import { executeTool } from '../tools/index.js';
import { mergeSlidesIntoPost, persistPostContent } from '../../design/postHelper.js';
import { snapshotPost } from '../../design/postVersions.js';
import { runWithAiContext, enrichAiContext } from '../../ai/aiContext.js';
import { logger } from '../../infra/logger.js';
import { runPlanner, type SlideSkeletonItem } from '../planner/index.js';
import { parseRequestedSlideCount } from '../pipeline.js';
import { extractBracketedJson, stripBracketedJson, mapDeviationsToEdits } from '../../studio/tagExtract.js';
import { parseDispatchTag, stripDispatchTag, type ParsedDispatchTag } from '../../studio/dispatchTag.js';
import type { DesignFormat } from '../../design/canvasSize.js';
import { brainTools, executeSkill } from './skills.js';
import { generatePhotoBuffer } from '../../media/imageResolver.js';

/** A fila falhou antes do worker receber o job; não deixe a sessão ocupada. */
async function enqueuePipelineOrFailSession(
  params: Parameters<typeof enqueuePipeline>[0],
  action: string,
): Promise<void> {
  try {
    await enqueuePipeline(params);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    logger.error(`Falha ao enfileirar o pipeline (${action})`, { error: detail, sessionId: params.sessionId });
    try {
      await updateSession(params.sessionId, {
        phase: 'error',
        workerStatus: 'error',
        progress: 0,
        progressLabel: '',
      });
      const session = await getSession(params.sessionId);
      if (session) emitSessionState(params.sessionId, session);
    } catch (stateError) {
      logger.error('Não foi possível persistir o erro de enfileiramento', {
        error: stateError instanceof Error ? stateError.message : String(stateError),
        sessionId: params.sessionId,
      });
    }
    ws.error(params.sessionId, `Não consegui iniciar a geração (${action}). Verifique a fila e tente novamente.`);
  }
}

function parseQuestionTag(response: string, mode: ReviewMode): FabricaQuestion | null {
  // Extrator balanceado: a regex lazy antiga truncava no primeiro `}` seguido de
  // `]`, o que quebrava a tag sempre que uma opção era objeto (`{label, ...}`).
  const match = extractBracketedJson(response, 'QUESTION');
  if (!match) return null;

  try {
    const parsed = JSON.parse(match.json) as {
      q?: string;
      options?: unknown;
      kind?: string;
      field?: string;
      helperText?: string;
      allowFreeform?: boolean;
      allowSkip?: boolean;
    };

    if (typeof parsed.q !== 'string' || parsed.q.trim().length === 0 || !Array.isArray(parsed.options)) {
      return null;
    }

    const options = parsed.options
      .map((option, index) => {
        if (typeof option === 'string') {
          return { id: `option-${index + 1}`, label: option, value: option };
        }
        if (option && typeof option === 'object' && typeof (option as { label?: unknown }).label === 'string') {
          const optionObj = option as { id?: unknown; label: string; description?: unknown; value?: unknown };
          return {
            id: typeof optionObj.id === 'string' ? optionObj.id : `option-${index + 1}`,
            label: optionObj.label,
            description: typeof optionObj.description === 'string' ? optionObj.description : undefined,
            value: typeof optionObj.value === 'string' ? optionObj.value : optionObj.label,
          };
        }
        return null;
      })
      .filter((option): option is NonNullable<typeof option> => option !== null);

    if (options.length === 0) return null;

    const allowedKinds = new Set<FabricaQuestion['kind']>(['palette', 'format', 'priority', 'brief', 'style', 'generic']);
    const kind = typeof parsed.kind === 'string' && allowedKinds.has(parsed.kind as FabricaQuestion['kind'])
      ? parsed.kind as FabricaQuestion['kind']
      : 'generic';

    return {
      id: randomUUID(),
      kind,
      question: parsed.q.trim(),
      options,
      allowFreeform: parsed.allowFreeform !== false,
      allowSkip: parsed.allowSkip !== false,
      mode,
      source: 'model',
      field: typeof parsed.field === 'string' ? parsed.field : undefined,
      helperText: typeof parsed.helperText === 'string' ? parsed.helperText : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * O portão das regras 1, 2 e 4 (docs/features/06_modo_guiado_pergunta_ativa.md): o
 * modelo PEDE a pergunta, o servidor decide se ela aparece. Um modelo que esquece o que
 * já perguntou não pode transformar esquecimento em pop-up — e era exatamente isso que
 * acontecia, porque cada reemissão vinha com um id novo e a tela a tratava como
 * pergunta inédita.
 */
function admitirPergunta(
  question: FabricaQuestion | null,
  session: Pick<FabricaSession, 'answeredQuestions' | 'modelQuestionCount' | 'phase' | 'reviewMode' | 'currentDesign'>,
): FabricaQuestion | null {
  if (!question) return null;

  const veredito = admitModelQuestion({
    question: question.question,
    field: question.field,
    answered: session.answeredQuestions,
    askedCount: session.modelQuestionCount,
    generationActive: isActiveGenerationPhase(session.phase),
    hasGenerated: (session.currentDesign?.length ?? 0) > 0,
    autoMode: session.reviewMode === 'auto',
  });
  if (veredito.admit) return question;

  const anterior: AnsweredQuestion | undefined =
    veredito.reason === 'ja-respondida' ? veredito.previous : undefined;
  logger.info('Pergunta do modelo recusada pelo modo guiado', {
    motivo: veredito.reason,
    pergunta: question.question,
    ...(anterior ? { jaRespondidaCom: anterior.answer } : {}),
  });
  return null;
}

function stripQuestionTag(content: string): string {
  // Remove tags de controle (QUESTION/EDIT/DISPATCH) da mensagem exibida ao usuário.
  // A detecção de despacho/edição usa o texto cru (fullResponse), então isto é seguro.
  // QUESTION/EDIT passam pelo extrator balanceado — a regex lazy antiga deixava
  // resíduo de JSON aninhado (opções-objeto, payload do [EDIT]) vazar para o chat.
  return dropStrayTagFragments(stripBracketedJson(
    stripBracketedJson(
      stripBracketedJson(
        stripBracketedJson(
          stripDispatchTag(content),
          'QUESTION',
        ),
        'EDIT',
      ),
      'MEMORY',
    ),
    'GENERATE_IMAGE',
  ));
}

function emitSessionState(
  sessionId: string,
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>,
  // Só a reconexão informa: as orientações vivem fora da sessão e o cliente que
  // volta (F5, queda de rede) precisa reconstruir a lista a partir do servidor.
  // Os demais emits omitem o campo, e o cliente então NÃO mexe na lista.
  advice?: AdviceItem[],
) {
  ws.sessionState(sessionId, {
    phase: session.phase,
    messages: session.messages,
    currentDesign: session.currentDesign,
    workerStatus: session.workerStatus,
    reviewMode: session.reviewMode,
    activeQuestion: session.activeQuestion,
    progress: session.progress,
    progressLabel: session.progressLabel,
    ...(advice ? { advice } : {}),
  });
}

/**
 * Fala do SERVIDOR fora do turno do modelo: aviso, roteiro proposto, resumo de edição,
 * confirmação de aprovar/refazer/parar. Manda o texto e FECHA o stream que ele abre.
 *
 * A tela liga o estado "respondendo" a cada `agent:token` e só o desliga no `agent:end`
 * (frontend/src/hooks/useStudioWs.ts). Um token solto depois do fim do turno a deixava presa
 * em "ocupado" sem nada rodando: o Enter passava a mandar ORIENTAÇÃO em vez de mensagem, o
 * servidor a devolvia ao campo (`advice.expired`, motivo `idle`) e a resposta digitada nunca
 * chegava a handleUserMessage. Na pausa do roteiro isso acontecia sempre, porque o próprio
 * roteiro é uma fala dessas: o cartão ficava na tela e a resposta no chat não contava.
 * Regra 3 de docs/features/06_modo_guiado_pergunta_ativa.md.
 *
 * Dentro do turno do modelo (o laço de stream em handleUserMessageInner) continua valendo
 * `ws.token`: ali quem fecha é o `ws.end` do fim do turno.
 */
function narrar(sessionId: string, texto: string): void {
  ws.token(sessionId, texto);
  ws.end(sessionId);
}

/**
 * A mensagem que fica no chat é o que a PESSOA respondeu, e nada mais — igual ao que o
 * frontend já mostra de forma otimista (useStudioWs `answerQuestion`). Antes o servidor
 * persistia "Em resposta à pergunta \"...\": x" e, na reidratação, a bolha da pessoa
 * MUDAVA na tela para um texto que ela não escreveu. A ligação pergunta→resposta que o
 * modelo precisa viaja só no turno dele (ver answerNoteForModel), não no histórico visível.
 */
export const SKIP_ANSWER_MESSAGE = 'Pode pular e decidir no modo automático.';

function buildQuestionAnswerMessage(
  _question: FabricaQuestion | null | undefined,
  payload: { optionLabel?: string; freeform?: string; skipped?: boolean },
): string {
  if (payload.skipped) return SKIP_ANSWER_MESSAGE;
  return payload.freeform?.trim() || payload.optionLabel?.trim() || SKIP_ANSWER_MESSAGE;
}

const BRAIN_MODEL = config.models.brain;

// ── Fluxo copy-first: detecção da copy oficial na conversa ─────────────────────
// A Gabi entrega a copy inteira (colada no chat ou como anexo de texto). Quando
// ela existe, o deck NÃO nasce de um brief resumido: o planner distribui esse
// texto verbatim pelos slides e o usuário aprova o roteiro ANTES da geração.

function decodeTextAttachment(a: ChatAttachment): string | null {
  const isText = (a.mimeType ?? '').startsWith('text/') || /\.(txt|md|markdown|csv)$/i.test(a.name ?? '');
  if (!isText) return null;
  if (a.textContent) return a.textContent;
  if (!a.dataBase64) return null;
  try {
    return Buffer.from(a.dataBase64, 'base64').toString('utf8');
  } catch {
    return null;
  }
}

function extractSourceCopy(messages: ChatMessage[]): string | undefined {
  const parts: string[] = [];
  for (const m of messages) {
    if (m.role !== 'user') continue;
    for (const a of m.attachments ?? []) {
      const text = decodeTextAttachment(a);
      if (text?.trim()) parts.push(`--- ${a.name} ---\n${text.trim()}`);
    }
    if (isPastedCopy(m.content)) parts.push(m.content);
  }
  const joined = parts.join('\n\n');
  return joined.length >= COPY_MIN_CHARS ? joined : undefined;
}

/** Resumo legível do roteiro para o chat (títulos + amostra da copy por slide). */
function resumoDoRoteiro(skeleton: SlideSkeletonItem[]): string {
  const MAX_LINHAS = 30;
  const linhas = skeleton.slice(0, MAX_LINHAS).map((s) => {
    const copyPreview = s.copy ? ` — “${s.copy.replace(/\s+/g, ' ').slice(0, 70)}${s.copy.length > 70 ? '…' : ''}”` : '';
    return `${s.order}. **${s.title}** (${s.layout_type})${copyPreview}`;
  });
  if (skeleton.length > MAX_LINHAS) linhas.push(`… e mais ${skeleton.length - MAX_LINHAS} slides.`);
  return linhas.join('\n');
}

const APROVAR_ROTEIRO_LABEL = 'Aprovar roteiro e gerar';

/**
 * Planeja o roteiro a partir da copy oficial e PAUSA para aprovação no chat.
 * A geração só é enfileirada quando o usuário aprova (interceptação determinística
 * em handleUserMessageInner) — é a pausa barata ANTES do trabalho caro.
 */
async function planAndAskApproval(
  sessionId: string,
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>,
  format: DesignFormat,
  fullBrief: string,
  sourceCopy: string,
  aspectRatio?: string,
  attachmentImages?: Array<{ url: string; name: string; role?: 'style-reference' | 'content-asset' }>,
): Promise<void> {
  // Status por bloco: só o aprovado (e o em revisão, como rascunho) vira roteiro. O texto com as
  // marcas segue intacto para o pipeline, que também usa fala/contexto como orientação.
  const marked = (await isBrainActiveForBrand(session.brandSlug)) ? parseCopyBlocks(sourceCopy) : null;
  const copyForPlanner = marked?.hasMarkers ? marked.copyForSlides : sourceCopy;
  if (marked?.hasMarkers && !copyForPlanner.trim()) {
    const aviso =
      'Todo o texto que você mandou está marcado como fala, contexto, apoio ou interno, e nada disso vira texto da peça. ' +
      'Me mande o texto de cada slide marcado como [APROVADO] (ou sem marca) que eu distribuo sem alterar nenhuma palavra.';
    narrar(sessionId, `\n\n${aviso}\n`);
    await appendMessage(sessionId, { role: 'assistant', content: aviso, timestamp: Date.now() });
    await updateSession(sessionId, { phase: 'listening', workerStatus: 'idle' });
    return;
  }

  await updateSession(sessionId, { phase: 'ready', workerStatus: 'running' });
  const planning = await getSession(sessionId);
  if (planning) emitSessionState(sessionId, planning);
  narrar(sessionId, session.reviewMode === 'auto'
    ? '\n\nRecebi a copy oficial — montando o roteiro para iniciar a geração automaticamente...\n'
    : '\n\nRecebi a copy oficial — montando o roteiro slide a slide para você aprovar antes de eu gerar...\n');

  try {
    const skeleton = await runPlanner({
      brief: fullBrief,
      brandContext: getSessionBrandContextSummary(session),
      format,
      targetSlideCount: parseRequestedSlideCount(fullBrief),
      sourceCopy: copyForPlanner,
    });

    if (session.reviewMode === 'auto') {
      await updateSession(sessionId, { phase: 'ready', workerStatus: 'running', activeQuestion: null, lastApprovedSkeleton: skeleton });
      const atual = await getSession(sessionId);
      if (atual) emitSessionState(sessionId, atual);
      narrar(sessionId, '\n\nRoteiro montado e aprovado automaticamente — iniciando a geração.\n');
      await enqueuePipelineOrFailSession({
        sessionId,
        brief: fullBrief,
        format,
        aspectRatio,
        approvedSkeleton: skeleton,
        sourceCopy,
        attachmentImages,
      }, 'roteiro automático');
      return;
    }

    const texto = `\n**Roteiro proposto (${skeleton.length} slides, copy oficial distribuída):**\n\n${resumoDoRoteiro(skeleton)}\n\n*Confira se a divisão da copy faz sentido. Ao aprovar, eu gero o deck inteiro de uma vez, sem mais pausas.*`;
    narrar(sessionId, texto);
    await appendMessage(sessionId, { role: 'assistant', content: texto.trim(), timestamp: Date.now() });

    await updateSession(sessionId, {
      pendingPlan: { format, aspectRatio, skeleton, sourceCopy, brief: fullBrief, attachmentImages },
      activeQuestion: {
        id: randomUUID(),
        kind: 'generic',
        question: 'O roteiro está bom?',
        options: [
          { id: 'aprovar', label: APROVAR_ROTEIRO_LABEL, description: 'Gerar o deck inteiro com esta estrutura e copy' },
          { id: 'ajustar', label: 'Ajustar o roteiro', description: 'Me diga o que mudar que eu replanejo' },
        ],
        allowFreeform: true,
        allowSkip: false,
        mode: session.reviewMode,
        source: 'system',
      },
      phase: 'listening',
      workerStatus: 'idle',
    });
    const atual = await getSession(sessionId);
    if (atual) emitSessionState(sessionId, atual);
  } catch (err) {
    // Planner indisponível: não trava a entrega — gera direto (o pipeline ainda
    // recebe a copy e replaneja lá dentro, só perde a pausa de aprovação).
    logger.error('Roteiro copy-first falhou; caindo para geração direta', { error: (err as Error).message });
    narrar(sessionId, '\n\n*Não consegui montar o roteiro prévio agora — vou gerar direto usando a copy como fonte.*\n');
    // Este ramo enfileira sem `approvedSkeleton`: o roteiro guardado de uma geração anterior (ou desta mesma, se o
    // erro veio depois de o modo automático gravá-lo) é de OUTRA copy e não pode ser reaproveitado numa regeneração
    // após recusa. Zerado, a regeneração seguinte replaneja a partir da copy da sessão.
    await updateSession(sessionId, { lastApprovedSkeleton: null });
    await enqueuePipelineOrFailSession({ sessionId, brief: fullBrief, format, sourceCopy, aspectRatio }, 'fallback copy-first');
  }
}

function normalizeAttachments(value: unknown): ChatAttachment[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const MAX_BASE64_CHARS = 12 * 1024 * 1024; // ~9MB binário

  const attachments = value
    .filter((item) => item && typeof item === 'object')
    .map((item) => item as WsAttachment)
    .filter((item) => {
      if (typeof item.name !== 'string' || typeof item.mimeType !== 'string') return false;
      const isSupportedType =
        item.mimeType.startsWith('image/') ||
        item.mimeType === 'application/pdf' ||
        item.mimeType.startsWith('text/') ||
        /\.(txt|md|markdown|csv)$/i.test(item.name);
      if (!isSupportedType) return false;
      return (
        typeof item.dataBase64 === 'string' &&
        item.dataBase64.trim().length > 0 &&
        item.dataBase64.length <= MAX_BASE64_CHARS
      );
    })
    .slice(0, 5)
    .map((item) => ({
      name: item.name,
      mimeType: item.mimeType,
      dataBase64: item.dataBase64,
    }));

  return attachments.length > 0 ? attachments : undefined;
}


// ── Bootstrap: registra handlers WebSocket ────────────────────────────────────

export function initBrainHandlers(): void {
  // Mensagem do usuário
  onWsMessage('message', async (sessionId, userId, data) => {
    const { content, attachments } = data as { content: string; attachments?: unknown };
    if (!content?.trim()) return;
    await handleUserMessage(sessionId, userId, content.trim(), normalizeAttachments(attachments));
  });

  // Orientações em tempo real e "Pausar e enviar" (substituem o /btw). O único
  // ponto em que precisam do cérebro é abrir o turno da mensagem que interrompeu.
  initAdviceHandlers({
    sendUserMessage: (sessionId, userId, content, attachments, opts) =>
      handleUserMessage(sessionId, userId, content, normalizeAttachments(attachments), opts),
  });

  onWsMessage('question:answer', async (sessionId, userId, data) => {
    const payload = (data ?? {}) as {
      optionLabel?: string;
      freeform?: string;
      skipped?: boolean;
      attachments?: unknown;
    };
    const session = await getSession(sessionId);
    const message = buildQuestionAnswerMessage(session?.activeQuestion, payload);
    if (!message.trim()) return;
    await handleUserMessage(sessionId, userId, message, normalizeAttachments(payload.attachments));
  });

  // Aprovação manual do resultado
  onWsMessage('review:approve', async (sessionId, userId) => {
    const session = await getSession(sessionId);
    // Mesmo controle do decline: aprovar agora muda o status do post.
    if (session && userId && session.userId && session.userId !== userId) return;

    // Revisor reprovou → a pipeline salvou como rascunho com a reprovação na porta final.
    // Aprovar é a pessoa assumir a peça: a reprovação sai e o post vira pronto. As outras
    // pendências da porta (texto em revisão etc.) continuam valendo.
    try {
      const postRow = await prisma.post.findFirst({
        where: { content: { path: ['sessionId'], equals: sessionId } },
        select: { id: true, status: true, content: true },
        orderBy: { createdAt: 'desc' },
      });
      const cleared = postRow ? clearReviewRejection(postRow.content) : null;
      if (postRow && cleared !== null) {
        await prisma.post.update({
          where: { id: postRow.id },
          data: {
            content: cleared as Prisma.InputJsonValue,
            ...(postRow.status === 'DRAFT' ? { status: 'READY' as const } : {}),
          },
        });
        const page = session?.currentDesign?.[0];
        const clearedPage = page ? clearReviewRejection(page) : null;
        if (clearedPage) {
          await updateSession(sessionId, { currentDesign: [clearedPage, ...(session?.currentDesign ?? []).slice(1)] });
        }
      }
    } catch (err) {
      logger.warn('[review:approve] não consegui tirar a reprovação do post', { sessionId, error: (err as Error).message });
    }

    // Limpa o pendingReview junto: a decisão foi tomada, as deviations guardadas
    // não podem vazar para um decline FUTURO de um deck diferente.
    await updateSession(sessionId, { phase: 'done', activeQuestion: null, pendingReview: null });
    const updated = await getSession(sessionId);
    if (updated) emitSessionState(sessionId, updated);
    narrar(sessionId, '\n\nPerfeito! O design foi aprovado e está na galeria.');
  });

  // Rejeição manual com instruções de correção.
  //
  // Com arte existente + deviations do último review (session.pendingReview), o
  // decline vira um [EDIT] cirúrgico — só os slides apontados são refeitos e o
  // resto do deck sobrevive. Antes a recusa sempre regenerava TUDO: recusar por
  // 2 slides ruins destruía os outros 13 bons. Sem arte ou sem deviations úteis,
  // cai no comportamento legado (regeneração total com o brief).
  onWsMessage('review:decline', async (sessionId, userId, data) => {
    const { reason } = (data ?? {}) as { reason?: string };
    const session = await getSession(sessionId);
    if (!session) return;

    // Ownership check no mesmo padrão do handleUserMessage: sem isto, quem tivesse
    // o sessionId de outra pessoa poderia rejeitar e REGENERAR o deck dela.
    if (userId && session.userId && session.userId !== userId) return;

    const pending = session.pendingReview ?? null;

    // Comportamento legado: regeneração total. O pendingReview morre aqui também —
    // qualquer que seja o caminho do decline, a decisão sobre aquele review foi
    // tomada e ele não pode vazar para o próximo deck.
    const regenerarTudo = async (brief: string) => {
      await updateSession(sessionId, {
        phase: 'revising',
        workerStatus: 'running',
        activeQuestion: null,
        pendingReview: null,
      });
      const updated = await getSession(sessionId);
      if (updated) emitSessionState(sessionId, updated);
      narrar(sessionId, '\n\nEntendido, vou corrigir. Um momento...');
      // Reaproveita a copy já enviada na sessão e o roteiro aprovado, quando existem: com o cérebro global a
      // geração só roda com texto aprovado, e sem eles a pessoa receberia "só gera com texto aprovado" embora
      // já tenha mandado a copy. O pipeline faz a mesma limpeza de [INTERNO]/[NÃO EXIBIR] que na 1a geração.
      // Só com o cérebro ligado para a marca (o padrão, com ou sem ficha): na saída de emergência
      // (DESIGNER_BRAIN_GLOBAL=off) sem ficha, a regeneração segue exatamente como antes.
      const brainOn = await isBrainActiveForBrand(session.brandSlug);
      const sourceCopy = brainOn ? extractSourceCopy(session.messages) : undefined;
      const approvedSkeleton = brainOn && session.lastApprovedSkeleton?.length ? session.lastApprovedSkeleton : undefined;
      await enqueuePipelineOrFailSession({
        sessionId,
        brief,
        format: 'presentation',
        ...(sourceCopy ? { sourceCopy } : {}),
        ...(approvedSkeleton ? { approvedSkeleton } : {}),
        // A correção fica no modelo em que a peça foi feita: a janela da recusa não oferece troca.
        ...(session.artistChoice ? { artistChoice: session.artistChoice } : {}),
      }, 'regeneração após recusa');
    };

    // Fonte de verdade da arte é o Post (mesmo padrão do applySlideEdits): o
    // currentDesign do Redis expira e volta vazio na reconexão — decidir "não há
    // arte" por ele regeneraria um deck que existe.
    const postRow = await prisma.post.findFirst({
      where: { content: { path: ['sessionId'], equals: sessionId } },
      include: { slides: { orderBy: { position: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });

    const arte = (postRow ? mergeSlidesIntoPost(postRow).content : null) as {
      kind?: string;
      slides?: unknown[];
    } | null;
    const totalSlides = arte?.kind === 'html-design' && Array.isArray(arte.slides)
      ? arte.slides.length
      : 0;
    const temArte = postRow !== null && totalSlides > 0;

    if (temArte) {
      const edits = mapDeviationsToEdits(pending?.deviations ?? [], reason, totalSlides);
      if (edits.length > 0) {
        // Edição cirúrgica: applySlideEdits já snapshot, emite progresso, persiste
        // e atualiza o preview ao vivo — aqui só tratamos o desfecho.
        const resultado = await applySlideEdits(sessionId, session, JSON.stringify({ edits }));
        if (resultado.outcome === 'editado') {
          const slides = [...new Set(edits.map((e) => e.index + 1))].sort((a, b) => a - b).join(', ');
          // Peça salva como rascunho pela reprovação do revisor: o ajuste não passou por outra revisão,
          // então ela segue rascunho, e o cartão Aprovar/Refazer volta para a pessoa decidir de novo.
          const aindaReprovada = clearReviewRejection(postRow?.content) !== null;
          narrar(
            sessionId,
            `\n\nAjustei os slides ${slides} com base na revisão e mantive o resto do design intacto.` +
              (aindaReprovada ? ' A peça segue como rascunho: confira e aprove para marcá-la como pronta.' : ''),
          );
          await updateSession(sessionId, { pendingReview: null });
          if (aindaReprovada) {
            ws.notify(sessionId, { kind: 'needs_review', message: `Ajustei os slides ${slides}. Confira e aprove.`, sessionId });
          }
          return;
        }
        if (resultado.outcome === 'falhou') {
          // Diz a verdade antes de regenerar: a cirurgia falhou, então o que resta
          // é o que o decline sempre fez.
          narrar(sessionId, `\n\n*Não consegui aplicar os ajustes pontuais (${resultado.motivo}) — vou refazer a peça inteira.*`);
        }
        // 'sem-arte' aqui = a arte sumiu entre a checagem e a edição; cai no legado.
      }
    }

    // Brief do legado: o motivo da pessoa primeiro; sem ele, o feedback do revisor
    // (quando há arte — as deviations viraram texto útil); senão o default de sempre.
    const brief = reason ?? (temArte ? pending?.feedback : undefined) ?? 'Refazer com melhorias gerais';
    await regenerarTudo(brief);
  });

  // Trocar modo auto/manual
  onWsMessage('mode:set', async (sessionId, _, data) => {
    const { mode } = data as { mode: 'auto' | 'manual' };
    const current = await getSession(sessionId);
    const nextQuestion = current?.activeQuestion
      ? { ...current.activeQuestion, mode }
      : current?.activeQuestion ?? null;
    await updateSession(sessionId, {
      reviewMode: mode,
      activeQuestion: nextQuestion,
    });
    const latest = await getSession(sessionId);
    if (latest) emitSessionState(sessionId, latest);
  });

  // Cancelar geração da IA
  onWsMessage('generation:cancel', async (sessionId, userId) => {
    const session = await getSession(sessionId);
    if (!session) return;

    // Validação de ownership
    if (userId && session.userId && session.userId !== userId) return;

    // Atualiza o estado da sessão para interromper a execução no pipeline
    await updateSession(sessionId, {
      workerStatus: 'idle',
      phase: 'listening',
    });

    const latest = await getSession(sessionId);
    if (latest) emitSessionState(sessionId, latest);

    // Emite mensagem no chat informando o cancelamento
    narrar(sessionId, '\n\nGeração interrompida pelo usuário.');

    // Cancela/remove os jobs correspondentes na fila do BullMQ
    try {
      const { pipelineQueue } = await import('../../infra/queue.js');
      const jobs = await pipelineQueue.getJobs(['active', 'waiting', 'delayed']);
      for (const job of jobs) {
        if (job.id?.startsWith(`${sessionId}-`)) {
          await job.remove().catch(() => {});
        }
      }
    } catch (err) {
      logger.error('Erro ao cancelar jobs do pipeline no BullMQ', { sessionId, error: (err as Error).message });
    }
  });
}

// ── Criar sessão ──────────────────────────────────────────────────────────────

export async function createBrainSession(params: {
  sessionId: string;
  brandSlug: string;
  userId?: string;
  brandContextSummary: string;
  presentationConfig?: PresentationConfig;
  /** Pasta de destino do deck. A rota já validou que ela é desta marca. */
  folderId?: string | null;
}) {
  const reviewMode: ReviewMode = params.presentationConfig?.autoMode ? 'auto' : 'manual';
  const session = await createSession(params.sessionId, params.brandSlug, params.userId, reviewMode, params.folderId);

  // Injeta contexto de marca na memória da sessão
  await appendMessage(params.sessionId, {
    role: 'system',
    content: `Contexto da marca:\n${params.brandContextSummary}`,
    timestamp: Date.now(),
  });

  if (params.userId) await touchRecentBrand(params.userId, params.brandSlug);

  return session;
}

// ── Reconectar sessão existente ───────────────────────────────────────────────

export async function reconnectSession(sessionId: string, userId?: string) {
  // Tenta hot cache primeiro (reabertura rápida de aba)
  const recent = await getRecentSession(sessionId);
  if (recent) {
    if (userId && recent.userId && recent.userId !== userId) return null;
    emitSessionState(sessionId, recent, await adviceForReconnect(sessionId));
    return recent;
  }

  let session = await getSession(sessionId);
  
  // Fallback: se a sessão expirou no Redis, tenta recuperar do histórico do Post
  if (!session) {
    try {
      // Procura post que contenha esse sessionId no content (JSON)
      const post = await prisma.post.findFirst({
        where: {
          content: {
            path: ['sessionId'],
            equals: sessionId
          }
        },
        include: { brand: true, slides: { orderBy: { position: 'asc' } } }
      });
      
      if (post && post.content) {
        const postWithSlides = mergeSlidesIntoPost(post);
        const content = (postWithSlides?.content ?? {}) as {
          chatHistory?: ChatMessage[];
          pages?: FabricaSession['currentDesign'];
        };
        if (content.chatHistory) {
          // Recria a sessão no Redis a partir do histórico
          // Dono da sessão é quem criou o post — não "o dono da marca" (campo legacy removido).
          session = await createSession(sessionId, post.brand.slug, post.createdById ?? undefined);
          session.messages = content.chatHistory;
          session.phase = 'done';
          if (content.pages) {
            session.currentDesign = content.pages;
          } else if ((content as { kind?: unknown }).kind === 'html-design') {
            session.currentDesign = [content];
          }
          await updateSession(sessionId, session);
          logger.info('Sessão recuperada a partir do Post', { sessionId, postId: post.id });
        }
      }
    } catch (err) {
      logger.error('Erro ao recuperar sessão do banco', { error: (err as Error).message });
    }
  }

  if (!session) return null;
  if (userId && session.userId && session.userId !== userId) return null;

  emitSessionState(sessionId, session, await adviceForReconnect(sessionId));
  return session;
}

/**
 * Orientações para reidratar o cliente que reconectou. Se ninguém está trabalhando,
 * pendente é resto de uma geração que caiu sem varrer (crash do worker, retry
 * esgotado): expira agora, em vez de mostrar para sempre um "pendente" que nada
 * vai consumir. O evento advice.expired devolve o texto ao campo de quem o enviou.
 */
async function adviceForReconnect(sessionId: string): Promise<AdviceItem[]> {
  if (!(await isSessionBusy(sessionId))) await expirePendingAdvice(sessionId, 'ended');
  return listAdvice(sessionId);
}

// ── Processar mensagem do usuário ─────────────────────────────────────────────

function getSessionBrandContextSummary(session: NonNullable<Awaited<ReturnType<typeof getSession>>>): string {
  const systemMessage = session.messages.find((message) => message.role === 'system');
  if (!systemMessage?.content) return '';
  return systemMessage.content.replace(/^Contexto da marca:\s*/u, '').trim();
}

async function handleUserMessage(
  sessionId: string,
  userId: string | undefined,
  userMessage: string,
  attachments?: ChatAttachment[],
  opts?: { interruptionNote?: string },
): Promise<void> {
  // Registrado ANTES de qualquer await: a partir daqui o cérebro conta como ocupado
  // (orientações passam a ser aceitas) e o stream pode ser abortado por "Pausar e enviar".
  const { turn, end } = beginBrainTurn(sessionId);
  try {
    // O chat é o caminho mais usado do produto: sem o contexto aqui, o gasto de IA
    // dele ficaria sem marca e o teto por marca seria furado justamente por ele.
    return await runWithAiContext({ sessionId, userId, feature: 'chat', requestId: sessionId }, () =>
      handleUserMessageInner(sessionId, userId, userMessage, attachments, opts?.interruptionNote, turn.controller.signal),
    );
  } finally {
    // Sai do registro ANTES de varrer as pendentes: a varredura decide pelo estado, e
    // a segunda checagem de submitAdvice só fecha a corrida se a ordem for esta.
    end();
    await settleAdviceAfterBrainTurn(sessionId).catch((err) =>
      logger.warn('Falha ao varrer orientações ao fim do turno', { sessionId, error: (err as Error).message }),
    );
  }
}

/**
 * Escopos de orientação "aplicada" que ainda valem ao começar um turno normal: as do
 * deck em andamento (retry do job, retomada após Amostra de Estilo). As do chat e as
 * de decks antigos saem da lista.
 */
function keepAdviceScopes(session: FabricaSession): string[] {
  const ids = [
    (session.currentDesign?.[0] as { postId?: string } | undefined)?.postId,
    session.pendingStyleProof?.postId,
    session.pendingImageCandidates?.postId,
  ];
  return ids.filter((id): id is string => typeof id === 'string' && id.length > 0);
}

/** A pausa do pipeline que está esperando resposta. Elas são sequenciais: só uma por vez. */
function pausaAberta(session: FabricaSession): { kind: PauseKind } | null {
  if (session.pendingPhotoRule) return { kind: 'foto-real' };
  if (session.pendingPlan) return { kind: 'roteiro' };
  if (session.pendingStyleProof) return { kind: 'amostra-de-estilo' };
  if (session.pendingImageCandidates) return { kind: 'candidatos-de-imagem' };
  return null;
}

async function handleUserMessageInner(
  sessionId: string,
  userId: string | undefined,
  userMessage: string,
  attachments?: ChatAttachment[],
  interruptionNote?: string,
  signal?: AbortSignal,
): Promise<void> {
  // Retry curto para absorver gap de reconexão Redis pós-ECONNRESET
  let session = await getSession(sessionId);
  if (!session) {
    await new Promise(r => setTimeout(r, 1200));
    session = await getSession(sessionId);
  }
  if (!session) {
    ws.error(sessionId, 'Sessão expirou ou não foi encontrada. Recarregue a página.');
    return;
  }

  if (userId && session.userId && session.userId !== userId) return;

  // Turno normal = ciclo novo: some da lista o que já foi resolvido. Num "Pausar e
  // enviar" NÃO limpa — as orientações levadas junto com a mensagem ainda estão sendo
  // mostradas como aplicadas, e o usuário acabou de vê-las mudarem de estado.
  if (!interruptionNote) {
    await pruneAdvice(sessionId, { keepScopes: keepAdviceScopes(session) });
  }

  // A marca só se conhece depois de carregar a sessão; sem isto o gasto do chat
  // não cairia no teto da marca.
  enrichAiContext({ brandSlug: session.brandSlug });

  // Sobe cada foto anexada pro R2 assim que chega (com SVG higienizado) — ver
  // lib/chatAttachments.ts pelo porquê. Após subir pro R2, limpamos dataBase64
  // na versão persistida (Redis/WS/Postgres), mantendo em memória apenas para
  // este turno do Gemini enxergar os pixels.
  if (attachments && attachments.length > 0) {
    await uploadChatAttachments(attachments, session.brandSlug);
  }
  const persistedAttachments = stripUploadedBase64(attachments);

  // ── Há uma pausa do pipeline na tela? A resposta é lida AQUI, sem modelo (regra 3) ──
  // Roteiro, amostra de estilo, regra de foto real e candidatos de imagem só entendiam o
  // rótulo exato do botão (ou uma regex curta). Quem respondia conversando — "sim, pode
  // seguir" — perdia a pausa e via a pergunta voltar depois de um replanejamento. Agora
  // a mensagem digitada vale: aprovação clara aprova, dúvida mantém a pausa aberta, e o
  // resto segue como sempre (a pausa morre e o modelo responde). Ver studio/pauseReply.ts.
  const pausa = pausaAberta(session);
  const temAnexo = (attachments?.length ?? 0) > 0;
  const veredito = pausa ? classifyPauseReply(userMessage, pausa.kind, { hasAttachments: temAnexo }) : null;
  const aprovou = (kind: PauseKind): boolean => pausa?.kind === kind && veredito === 'approve';
  // Dúvida não é decisão. A pausa continua aberta e o MESMO cartão segue gravado na sessão
  // durante o turno inteiro: nunca existe pausa viva sem o cartão dela.
  const pausaMantida: { kind: PauseKind; question: FabricaQuestion } | null =
    pausa && veredito === 'undecided' && session.activeQuestion?.source === 'system'
      ? { kind: pausa.kind, question: session.activeQuestion }
      : null;

  // Persiste mensagem do usuário
  await appendMessage(sessionId, {
    role: 'user',
    content: userMessage,
    timestamp: Date.now(),
    attachments: persistedAttachments,
    // Aprovar uma pausa é resposta de controle, não pedido de design: fica fora do briefing.
    ...(veredito === 'approve' ? { pauseReply: true } : {}),
  });
  // ── A pergunta ativa fecha AQUI, com qualquer mensagem (regra 3) ─────────────
  // Vale o clique na opção, o texto livre, o "pular" e — o caso que estava quebrado —
  // uma mensagem digitada normalmente no chat. Antes a pergunta só saía da sessão e
  // nada registrava que ela tinha sido respondida: o modelo, sem memória do que
  // perguntou, repetia a pergunta, `parseQuestionTag` gerava um uuid novo e o cartão
  // voltava à tela como pop-up. Agora o par pergunta→resposta vai para o registro da
  // sessão, e é ele que recusa a repetição (ver studio/questionLedger.ts).
  //
  // Perguntas do SISTEMA (roteiro, regra de foto, amostra de estilo, candidatos de
  // imagem) ficam fora do registro: são pontos de decisão do pipeline, com máquina de
  // estado própria (pending*), e recusar uma delas não é uma decisão fechada.
  let answerNote: string | undefined;
  if (session.activeQuestion && !pausaMantida) {
    const respondida = session.activeQuestion;
    const doModelo = respondida.source !== 'system';
    // "Pular" é "decida você": o sistema não pergunta mais nada nesta conversa (regra 1).
    const pulou = userMessage.trim() === SKIP_ANSWER_MESSAGE;
    await updateSession(sessionId, {
      activeQuestion: null,
      ...(doModelo ? { answeredQuestions: recordAnswer(session.answeredQuestions, respondida, userMessage) } : {}),
      ...(pulou ? { modelQuestionCount: MAX_MODEL_QUESTIONS } : {}),
    });
    if (doModelo) answerNote = answerNoteForModel(respondida, userMessage);
  }
  // A pergunta de uma pausa é um cartão, não uma mensagem: ela não está no histórico. Sem
  // esta nota o modelo recebe "não quero essa regra" sem saber de que regra se fala.
  if (pausa && veredito && veredito !== 'approve') {
    answerNote = pauseNoteForModel(pausa.kind, pausaMantida ? 'undecided' : 'decline');
  }

  // ── Regra de foto real: a confirmação não passa pelo LLM ─────────────────────
  // Confirmou/ativou (no botão ou digitando "sim", "pode ativar") → a regra vale para a
  // conversa inteira e a geração pedida segue exatamente como foi pedida. Dúvida mantém a
  // pausa. Qualquer outra resposta cancela a pausa e a conversa continua; o próximo pedido
  // de geração pergunta de novo.
  if (session.pendingPhotoRule) {
    const pedido = session.pendingPhotoRule;
    if (aprovou('foto-real')) {
      await updateSession(sessionId, { photoRule: 'on', pendingPhotoRule: null, activeQuestion: null });
      ws.end(sessionId);
      const retomada = await getSession(sessionId);
      if (retomada) await executeDispatch(sessionId, retomada, pedido);
      return;
    }
    if (pausaMantida?.kind !== 'foto-real') await updateSession(sessionId, { pendingPhotoRule: null });
  }

  // ── Pausa do fluxo copy-first: a aprovação do roteiro é DETERMINÍSTICA ───────
  // O roteiro pendente foi mostrado no chat; a resposta não passa pelo LLM (que
  // poderia "decidir" replanejar). Aprovou → gera com o roteiro exato aprovado.
  // Dúvida ("quantos slides são?") → o roteiro continua valendo e o cartão segue na tela.
  // Qualquer outra resposta → o plano pendente morre e a conversa segue; um
  // próximo [DISPATCH] replaneja com o contexto novo.
  if (session.pendingPlan) {
    const plan = session.pendingPlan;
    if (aprovou('roteiro')) {
      await updateSession(sessionId, { pendingPlan: null, activeQuestion: null, phase: 'ready', workerStatus: 'running', lastApprovedSkeleton: plan.skeleton });
      const aprovada = await getSession(sessionId);
      if (aprovada) emitSessionState(sessionId, aprovada);
      ws.token(sessionId, '\nRoteiro aprovado — gerando o deck inteiro agora, sem mais pausas.\n');
      ws.end(sessionId);
      await enqueuePipelineOrFailSession({
        sessionId,
        brief: plan.brief,
        format: plan.format,
        aspectRatio: plan.aspectRatio,
        approvedSkeleton: plan.skeleton,
        sourceCopy: plan.sourceCopy,
        attachmentImages: plan.attachmentImages,
      }, 'roteiro aprovado');
      return;
    }
    if (pausaMantida?.kind !== 'roteiro') await updateSession(sessionId, { pendingPlan: null });
  }

  // ── Pausa estratégica (Amostra de Estilo) ────────────────────────────────────
  if (session.pendingStyleProof) {
    const proof = session.pendingStyleProof;
    if (aprovou('amostra-de-estilo')) {
      await updateSession(sessionId, { pendingStyleProof: null, activeQuestion: null, phase: 'ready', workerStatus: 'running' });
      const aprovada = await getSession(sessionId);
      if (aprovada) emitSessionState(sessionId, aprovada);
      ws.token(sessionId, '\nEstilo aprovado — gerando o restante da apresentação com essa linguagem visual.\n');
      ws.end(sessionId);
      await enqueuePipelineOrFailSession({
        sessionId,
        brief: proof.brief,
        format: proof.format,
        aspectRatio: proof.aspectRatio,
        approvedSkeleton: proof.skeleton,
        sourceCopy: proof.sourceCopy,
        postId: proof.postId,
        resumeFromStyleProof: true,
      }, 'retomada de estilo');
      return;
    }
    // Se não aprovou, o fluxo morre aqui e o LLM responde (podendo disparar outro DISPATCH).
    // Dúvida não é reprovação: a amostra continua esperando.
    if (pausaMantida?.kind !== 'amostra-de-estilo') await updateSession(sessionId, { pendingStyleProof: null });
  }

  // ── Bundle de candidatos de imagem ambíguos (reaproveitamento "meio-termo") ──
  // O cartão só tem os dois botões (allowFreeform:false), mas a caixa do chat continua
  // aberta: "usa as da biblioteca" digitado é a mesma escolha. Aqui a peça já está pela
  // metade, então quem não escolheu NÃO perde a pausa — só uma desistência dita com todas
  // as letras ("cancela") a encerra.
  if (session.pendingImageCandidates) {
    const pending = session.pendingImageCandidates;
    const escolha = aprovou('candidatos-de-imagem') ? classifyImageChoice(userMessage) : null;
    const aceitouBiblioteca = escolha === 'library';
    const pediuNovas = escolha === 'new';

    if (aceitouBiblioteca || pediuNovas) {
      await updateSession(sessionId, { pendingImageCandidates: null, activeQuestion: null, phase: 'ready', workerStatus: 'running' });
      const retomando = await getSession(sessionId);
      if (retomando) emitSessionState(sessionId, retomando);
      ws.token(sessionId, aceitouBiblioteca
        ? '\nCombinado, usando as fotos sugeridas da biblioteca — gerando o restante do design.\n'
        : '\nSem problema, gerando fotos novas pra esses slides.\n');
      ws.end(sessionId);
      await enqueuePipelineOrFailSession({
        sessionId,
        brief: pending.brief,
        format: pending.format,
        aspectRatio: pending.aspectRatio,
        approvedSkeleton: pending.enrichedSkeleton,
        sourceCopy: pending.sourceCopy,
        postId: pending.postId,
        resumeFromImageApproval: true,
        imageCandidateDecision: {
          decision: aceitouBiblioteca ? 'accept' : 'regenerate',
          candidates: pending.candidates,
        },
      }, 'decisão de imagens');
      return;
    }
    // Desistência: não deixa a sessão travada num bundle morto.
    if (pausaMantida?.kind !== 'candidatos-de-imagem') await updateSession(sessionId, { pendingImageCandidates: null });
  }

  const latestSession = await getSession(sessionId);
  if (!latestSession) return;

  const brandContextSummary = getSessionBrandContextSummary(latestSession);

  // Constrói histórico para o LLM (apenas user + assistant) limitado a uma
  // janela recente e sem reenviar blobs base64 antigos de turnos passados.
  const MAX_HISTORY_MESSAGES = 24;
  const MAX_INLINE_MEDIA_TURNS = 2;
  const allDialogMessages = latestSession.messages
    .filter(m => m.role === 'user' || m.role === 'assistant');
  // Remove a última (já está em userMessage abaixo) antes de aplicar a janela.
  const previousDialogMessages = allDialogMessages.slice(0, -1);
  const windowedMessages = previousDialogMessages.slice(-MAX_HISTORY_MESSAGES);
  const mediaCutoff = Math.max(0, windowedMessages.length - MAX_INLINE_MEDIA_TURNS);
  const historyWithoutLast = windowedMessages.map((m, idx) => ({
    role: (m.role === 'user' ? 'user' : 'model') as 'user' | 'model',
    parts: buildMessageParts(
      m.content,
      idx < mediaCutoff ? stripUploadedBase64(m.attachments) : m.attachments,
    ),
  }));
  // A nota de interrupção e a de resposta à pergunta ativa vão só neste turno do modelo;
  // a mensagem PERSISTIDA (e o que o usuário vê no chat) continua sendo exatamente o que
  // ele digitou ou clicou.
  const systemNote = [interruptionNote, answerNote].filter(Boolean).join('\n');
  const currentTurnContents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [
    ...historyWithoutLast,
    { role: 'user' as const, parts: buildMessageParts(
      `[FASE: ${latestSession.phase.toUpperCase()}]\n\n${systemNote ? `[CONTEXTO DO SISTEMA]\n${systemNote}\n\n[MENSAGEM DO USUÁRIO]\n` : ''}${userMessage}`,
      attachments,
    ) },
  ];

  try {
    let activeQuestion = null;
    let fullResponse = '';
    // Orientações do usuário que chegaram enquanto este turno trabalhava. Cresce a cada
    // passo do loop e vai inteira no systemInstruction dos passos seguintes.
    const adviceTexts: string[] = [];
    let aborted = false;

    // Agent Loop (máximo de 3 iterações para evitar loop infinito com tools)
    for (let iteration = 0; iteration < 3; iteration++) {
      const functionCallsToExecute: Array<{ name: string; args: Record<string, unknown> }> = [];
      let stepResponse = '';

      if (signal?.aborted) { aborted = true; break; }

      // Ponto seguro de CONSUMO: o início de cada turno do modelo. Drena o que chegou
      // desde o último (atômico: já marca aplicada, com o passo em que entrou).
      const novas = await consumePendingAdvice(sessionId, {
        stage: iteration === 0 ? 'resposta do chat' : `resposta do chat (passo ${iteration + 1})`,
        scope: ADVICE_SCOPE_CHAT,
      });
      adviceTexts.push(...novas.map((a) => a.text));

      const brainActive = await isBrainActiveForBrand(latestSession.brandSlug);
      try {
        const stream = await generateStreamWithRetry(getGeminiClient(), {
          model: BRAIN_MODEL,
          contents: currentTurnContents,
          config: {
            systemInstruction: [
              buildBrainSystemPrompt({ brainActive, photoRuleOn: latestSession.photoRule === 'on' }),
              brandContextSummary ? `## Contexto atual da marca\n${brandContextSummary}` : '',
              // A memória do modo guiado (regra 6): sem este bloco o modelo recomeçava o
              // checklist pré-geração a cada turno e reperguntava o que já estava decidido.
              answeredQuestionsBlock(latestSession.answeredQuestions),
              brainAdviceBlock(adviceTexts),
            ].filter(Boolean).join('\n\n'),
            temperature: 0.7,
            thinkingConfig: { thinkingBudget: 6000 },
            tools: brainTools,
          },
        }, BRAIN_MODEL, {
          onRetry: ({ attempt }) => {
            ws.token(sessionId, attempt === 1
              ? '\n\nO modelo está com alta demanda. Tentando novamente...\n\n'
              : '\n\nAinda estou tentando destravar a geração...\n\n');
          },
          onFallback: () => {
            ws.token(sessionId, '\n\nTroquei para um modelo de fallback para não travar sua criação.\n\n');
          },
          abortSignal: signal,
        });

        for await (const chunk of stream) {
          // "Pausar e enviar": para de consumir e mantém o que já foi emitido.
          if (signal?.aborted) break;
          for (const part of chunk.candidates?.[0]?.content?.parts ?? []) {
            const fnCall = (part as { functionCall?: { name?: string; args?: Record<string, unknown> } }).functionCall;
            if (fnCall?.name) {
              functionCallsToExecute.push({ name: fnCall.name, args: fnCall.args ?? {} });
              continue;
            }

            if ((part as { thought?: boolean }).thought) {
              const thoughtText = (part as { text?: string }).text ?? '';
              if (thoughtText) {
                ws.emit(sessionId, 'thinking', { text: thoughtText });
              }
              continue;
            }
            const text = (part as { text?: string }).text ?? '';
            if (!text) continue;
            stepResponse += text;
            fullResponse += text;
            ws.token(sessionId, text);
          }
        }
      } catch (err) {
        // Abort do fetch chega como erro; o que importa é que FOI o usuário.
        if (signal?.aborted || err instanceof GenerationAbortedError) aborted = true;
        else throw err;
      }

      if (aborted || signal?.aborted) { aborted = true; break; }

      // Adiciona o que o modelo disse até agora no histórico da iteração
      if (stepResponse || functionCallsToExecute.length > 0) {
        const assistantParts: Array<Record<string, unknown>> = [];
        if (stepResponse) assistantParts.push({ text: stepResponse });
        for (const call of functionCallsToExecute) {
          assistantParts.push({ functionCall: call });
        }
        currentTurnContents.push({ role: 'model', parts: assistantParts });
      }

      if (functionCallsToExecute.length === 0) {
        // Nenhuma tool chamada, terminou a iteração do agente
        activeQuestion = admitirPergunta(parseQuestionTag(fullResponse, latestSession.reviewMode), latestSession);
        break;
      }

      // Executa as tools e devolve para o modelo
      const functionResponseParts: Array<Record<string, unknown>> = [];
      for (const call of functionCallsToExecute) {
        // Não dispara ferramenta nova depois do "Pausar e enviar"; a que já está em
        // andamento termina (não há como desfazê-la no meio).
        if (signal?.aborted) { aborted = true; break; }
        // Evento próprio em vez de texto enfiado no raciocínio: o front consegue
        // desenhar a ferramenta como ferramenta, e não como mais uma frase no
        // meio do pensamento. Os dois tipos já existiam no protocolo e nunca
        // tinham sido emitidos.
        ws.emit(sessionId, 'agent:tool_call', { name: call.name });
        let result: unknown;
        try {
          // `editarSlides` não passa pelo executeSkill: ela precisa da sessão e
          // do post, que o contexto das skills não carrega. Reaproveita o mesmo
          // applySlideEdits do caminho por marcador — snapshot, progresso,
          // persistência e preview ao vivo saem de graça, idênticos.
          if (call.name === 'editarSlides') {
            const r = await applySlideEdits(sessionId, latestSession, JSON.stringify(call.args ?? {}));
            // O desfecho volta ao MODELO como resposta da função: é ele que
            // conta ao usuário o que aconteceu, em vez de o código cuspir uma
            // frase pronta. "sem-arte" é informação, não erro — deixa o modelo
            // oferecer gerar do zero.
            result = r.outcome === 'editado'
              ? { ok: true, editado: true }
              : r.outcome === 'sem-arte'
                ? { ok: false, motivo: 'Ainda não existe arte nesta conversa para editar.' }
                : { ok: false, motivo: r.motivo };
            ws.emit(sessionId, 'agent:tool_result', {
              name: call.name,
              ok: r.outcome === 'editado',
              detail: r.outcome === 'editado' ? undefined : (r.outcome === 'sem-arte' ? 'nenhuma arte ainda' : r.motivo),
            });
          } else {
            result = await executeSkill(call.name, call.args, { userId: latestSession.userId, brandSlug: latestSession.brandSlug });
            const resRec = result && typeof result === 'object' ? (result as Record<string, unknown>) : null;
            const skillOk = !(resRec && (resRec.success === false || resRec.ok === false));
            const skillDetail = resRec && typeof resRec.error === 'string' ? resRec.error : undefined;
            ws.emit(sessionId, 'agent:tool_result', {
              name: call.name,
              ok: skillOk,
              ...(skillDetail ? { detail: skillDetail } : {}),
            });
          }
        } catch (err) {
          // Antes só havia o aviso de ABERTURA: uma skill que falhava deixava
          // "Acionando integração..." pendurado para sempre, e o erro subia e
          // derrubava o turno inteiro. Agora o modelo recebe a falha como
          // resposta da função e decide o que dizer.
          const motivo = err instanceof Error ? err.message : String(err);
          logger.warn('Skill falhou; devolvendo o erro ao modelo', { skill: call.name, error: motivo });
          result = { error: motivo };
          ws.emit(sessionId, 'agent:tool_result', { name: call.name, ok: false, detail: motivo });
        }
        functionResponseParts.push({
          functionResponse: {
            name: call.name,
            response: result
          }
        });
      }
      currentTurnContents.push({ role: 'user', parts: functionResponseParts });
    }

    // Interrompido por "Pausar e enviar": guarda o que o usuário chegou a ver, marcado
    // como cortado, e ENCERRA — sem dispatch, sem [EDIT], sem pergunta. Uma tag de ação
    // no meio de um texto pela metade não é um pedido; agir sobre ela refaria trabalho
    // que a pessoa acabou de mandar parar. Sem `session:state` de propósito: ele
    // devolveria o histórico do servidor e apagaria da tela a mensagem nova do
    // usuário, que só é persistida quando o turno seguinte abre.
    if (aborted) {
      const parcial = stripQuestionTag(fullResponse).replace(/\[(?:QUESTION|EDIT|DISPATCH|MEMORY|GENERATE_IMAGE)\b[\s\S]*$/, '').trim();
      if (parcial) {
        const marcador = '\n\n*[resposta interrompida]*';
        ws.token(sessionId, marcador);
        await appendMessage(sessionId, { role: 'assistant', content: parcial + marcador, timestamp: Date.now() });
      }
      // Com pausa mantida o cartão fica: a mensagem nova que motivou a parada é a próxima
      // resposta a ela.
      if (!pausaMantida) await updateSession(sessionId, { activeQuestion: null });
      ws.end(sessionId);
      return;
    }

    // Quando a resposta do modelo era SÓ a tag [QUESTION], o texto limpo sai VAZIO: o
    // histórico guardava uma mensagem de assistente em branco — `{role:'model',parts:[{text:''}]}`
    // para o Gemini — e no turno seguinte o modelo não tinha como saber que havia
    // perguntado. Era o que fazia a mesma pergunta voltar. Agora o que fica registrado é
    // a pergunta que ele fez, com as opções que ofereceu. Texto vazio sem pergunta
    // (ex.: resposta que era só um [DISPATCH]) não entra no histórico.
    //
    // Pausa mantida (a pessoa perguntou em vez de decidir): se o modelo só respondeu, o
    // MESMO cartão segue na tela e uma pergunta nova dele não disputa o lugar. Se o modelo
    // agiu ([DISPATCH] ou [EDIT]), a pausa antiga é descartada inteira antes da ação.
    const modeloAgiu = Boolean(parseDispatchTag(fullResponse) || extractBracketedJson(fullResponse, 'EDIT'));
    const pausaSegue = pausaMantida !== null && !modeloAgiu;
    if (pausaSegue) activeQuestion = null;
    const textoLimpo = stripQuestionTag(fullResponse).trim();
    const assistantMessage = textoLimpo || (activeQuestion ? questionAsHistoryText(activeQuestion) : '');

    // Persiste resposta do Brain
    if (assistantMessage) {
      await appendMessage(sessionId, { role: 'assistant', content: assistantMessage, timestamp: Date.now() });
    }
    await updateSession(sessionId, {
      ...(pausaSegue ? {} : { activeQuestion }),
      ...(pausaMantida && modeloAgiu
        ? { pendingPlan: null, pendingStyleProof: null, pendingImageCandidates: null, pendingPhotoRule: null }
        : {}),
      ...(activeQuestion?.source === 'model'
        ? { modelQuestionCount: (latestSession.modelQuestionCount ?? 0) + 1 }
        : {}),
    });

    // Sinaliza fim do stream conversacional (habilita input no frontend)
    ws.end(sessionId);

    const refreshedSession = await getSession(sessionId);
    if (refreshedSession) emitSessionState(sessionId, refreshedSession);

    // Detecta dispatch → inicia pipeline
    await detectAndDispatch(sessionId, refreshedSession ?? latestSession, fullResponse, userMessage);

  } catch (err) {
    ws.error(sessionId, humanizeGeminiError(err));
    // A tela fechou o cartão ao enviar. Com a pausa mantida ele continua gravado, e
    // pergunta gravada é pergunta mostrada (regra 5): devolve o estado para ele voltar.
    if (pausaMantida) {
      const atual = await getSession(sessionId).catch(() => null);
      if (atual) emitSessionState(sessionId, atual);
    }
  }
}

// ── Detectar sinal de despacho para o pipeline ────────────────────────────────

async function detectAndDispatch(
  sessionId: string,
  session: Awaited<ReturnType<typeof getSession>>,
  response: string,
  _userMessage: string,
): Promise<void> {
  if (!session) return;

  let semArteParaEditar = false;

  // [EDIT:{...}] — ajuste cirúrgico de uma arte existente, SEM regenerar tudo.
  // Extrator balanceado: a regex lazy antiga truncava o JSON no primeiro `}` seguido
  // de `]`, então o payload documentado do [EDIT] SEMPRE falhava no JSON.parse.
  const editMatch = extractBracketedJson(response, 'EDIT');
  if (editMatch) {
    const resultado = await applySlideEdits(sessionId, session, editMatch.json);

    // Editou preservando o resto: acabou aqui.
    if (resultado.outcome === 'editado') return;

    // Havia arte e a edição não deu. É preciso DIZER — o prompt manda a IA usar [EDIT]
    // ou [DISPATCH], nunca os dois, então antes daqui o código simplesmente retornava
    // em silêncio: a Gabi prometia "vou ajustar" e o design ficava intacto, sem erro
    // nenhum. E regenerar o deck por conta própria seria pior: ninguém pediu para
    // refazer a peça inteira.
    if (resultado.outcome === 'falhou') {
      narrar(
        sessionId,
        `\n\n*Não consegui fazer esse ajuste (${resultado.motivo}). O design continua como estava — descreva de outro jeito, ou peça para eu refazer a peça do zero.*\n`,
      );
      await updateSession(sessionId, { phase: 'done', workerStatus: 'idle' });
      const atual = await getSession(sessionId);
      if (atual) emitSessionState(sessionId, atual);
      return;
    }

    // `sem-arte`: ainda não existe deck para editar → é legítimo cair para geração.
    semArteParaEditar = true;
  }

  // [GENERATE_IMAGE:{...}] — gera uma imagem avulsa no chat para aprovação.
  const genImageMatch = extractBracketedJson(response, 'GENERATE_IMAGE');
  if (genImageMatch) {
    // Regra de foto real (Cérebro de IA §5): o Nano Banana não gera foto, pessoa nem cenário. A
    // ferramenta pedia uma imagem "realista" sem olhar para a regra, então por aqui dava para
    // gerar uma foto sintética mesmo com a regra ativa. Vale com a regra ativada no chat OU com o
    // projeto já tendo as regras do Designer.
    if (session.photoRule === 'on' || (await isBrainActiveForBrand(session.brandSlug))) {
      refuseImageGeneration(sessionId, genImageMatch.json);
    } else {
      // Processa a imagem em background sem travar.
      handleImageGeneration(sessionId, session, genImageMatch.json).catch(err => {
        logger.error('Erro na geração de imagem avulsa', { error: err.message });
        ws.emit(sessionId, 'image:proposal:error', { message: 'Falha ao gerar imagem' });
      });
    }
    // Continua executando (pode haver dispatch ou mais tags junto).
  }

  // [DISPATCH:presentation], [DISPATCH:carousel], [DISPATCH:presentation:proof]
  // ou [DISPATCH:carousel:9x16] (proporção pro Design — ver lib/dispatchTag.ts)
  const dispatch = parseDispatchTag(response);
  if (!dispatch) {
    // A IA pediu para EDITAR, não há arte, e ela não pediu geração. Sem isto, o pedido
    // morreria calado — o mesmo silêncio que este bloco inteiro existe para matar.
    // Não geramos por conta própria: criar uma peça do zero é uma decisão da pessoa.
    if (semArteParaEditar) {
      narrar(
        sessionId,
        '\n\n*Ainda não há nenhuma arte criada para eu ajustar. Quer que eu crie a peça do zero?*\n',
      );
      await updateSession(sessionId, { phase: 'listening', workerStatus: 'idle' });
      const atual = await getSession(sessionId);
      if (atual) emitSessionState(sessionId, atual);
    }
    return;
  }

  await executeDispatch(sessionId, session, dispatch);
}

const PHOTO_RULE_CONFIRM_LABEL = 'Confirmar regra de foto real';
const PHOTO_RULE_ACTIVATE_LABEL = 'Ativar regra de foto real';

/**
 * Arquivos de imagem que podem ser foto real: enviados pela pessoa (upload, Drive, Asana). Fora da
 * conta ficam o que o sistema gerou, as exportações de slide do Canva, o logo e o material do
 * brandbook: contar isso como "foto" enganava a pessoa (a Assinatura tinha 13 e nenhuma era foto).
 * Vale a biblioteca da marca e, num desdobramento, a da base.
 */
async function countLibraryImages(brandSlug: string): Promise<number | null> {
  try {
    const brand = await prisma.brand.findUnique({ where: { slug: brandSlug }, select: { id: true, parentBrandId: true } });
    if (!brand) return null;
    return await prisma.asset.count({
      where: {
        brandId: { in: resolveLibraryBrandIds(brand) },
        fileType: { in: ['image/jpeg', 'image/png', 'image/webp'] },
        source: { in: ['upload', 'drive', 'asana'] },
        NOT: { tags: { hasSome: ['LOGOTYPE', 'GRAPHIC_ELEMENT', 'ILLUSTRATION', 'brandbook', 'logo'] } },
      },
    });
  } catch {
    return null;
  }
}

/**
 * Antes da primeira geração da conversa, a regra de foto real é ativada (projeto sem as regras do
 * Designer) ou confirmada (projeto que já as tem) NO CHAT, junto do que o briefing pergunta: quais
 * fotos reais existem (Cérebro de IA §5 e §12). A geração pedida fica guardada e segue sozinha
 * quando a pessoa responde.
 */
async function askPhotoRule(
  sessionId: string,
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>,
  pedido: NonNullable<FabricaSession['pendingPhotoRule']>,
): Promise<void> {
  const jaTemRegras = await isBrainActiveForBrand(session.brandSlug);
  const [biblioteca, anexadas] = [
    await countLibraryImages(session.brandSlug),
    session.messages.filter((m) => m.role === 'user').flatMap((m) => m.attachments ?? []).filter((a) => a.mimeType.startsWith('image/')).length,
  ];
  const fotos = [
    biblioteca === null ? '' : biblioteca === 0 ? 'nenhuma foto enviada para a biblioteca' : `${biblioteca} foto(s) enviada(s) para a biblioteca`,
    `${anexadas} foto(s) anexada(s) nesta conversa`,
  ].filter(Boolean).join(' e ');

  await updateSession(sessionId, {
    phase: 'listening',
    workerStatus: 'idle',
    pendingPhotoRule: pedido,
    activeQuestion: {
      id: randomUUID(),
      kind: 'generic',
      question: [
        jaTemRegras ? 'Antes de começar: confirmo a regra de foto real para este projeto?' : 'Antes de começar: ativo a regra de foto real para este projeto?',
        'Uso somente as fotografias reais fornecidas (da biblioteca do projeto ou anexadas aqui). Nunca gero pessoa, rosto, banco de imagem nem cenário fotográfico artificial.',
        // Visto em produção (03/12): a pessoa leu "nunca gero" como "não posso gerar nada", recusou e a
        // geração não saía. A regra é obrigatória, então o cartão diz o que ela NÃO bloqueia.
        'A regra não impede a geração: formas, elementos gráficos e desenho vetorial continuam liberados. Ela vale para todo projeto.',
        'Onde faltar foto, deixo uma área reservada e limpa para ela entrar depois, no editor.',
        `Fotos reais disponíveis agora: ${fotos}.`,
      ].join('\n\n'),
      options: [
        jaTemRegras
          ? { id: 'photo-rule-confirm', label: PHOTO_RULE_CONFIRM_LABEL, description: 'Segue com a geração com essa regra' }
          : { id: 'photo-rule-activate', label: PHOTO_RULE_ACTIVATE_LABEL, description: 'Liga a regra nesta conversa e segue com a geração' },
      ],
      allowFreeform: false,
      allowSkip: false,
      mode: session.reviewMode,
      source: 'system',
      // O assistente já pode ter dito "a geração foi iniciada" (visto no teste real). O card é o que a
      // pessoa lê agora, e a tela descarta tokens que chegam depois do fim da resposta.
      helperText: 'Ainda não comecei a gerar: só começo depois da sua resposta.',
    },
  });
  const atual = await getSession(sessionId);
  if (atual) emitSessionState(sessionId, atual);
}

async function executeDispatch(
  sessionId: string,
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>,
  dispatch: ParsedDispatchTag | NonNullable<FabricaSession['pendingPhotoRule']>,
): Promise<void> {
  const { format, isProof, aspectRatio, imagePreference } = dispatch;

  // Regra de foto real (Cérebro de IA §5): estrutural, vale para todo projeto, e é ativada ou
  // confirmada pela pessoa no chat antes de gerar.
  if (session.photoRule !== 'on') {
    await askPhotoRule(sessionId, session, { format, isProof, aspectRatio, imagePreference });
    return;
  }

  // Concatena as intenções do usuário para formar o brief completo (essencial para edições)
  const rawBrief = session.messages
    // O clique na pergunta da regra de foto real é uma resposta de controle, não um pedido de design.
    .filter(m => m.role === 'user' && !m.pauseReply && ![PHOTO_RULE_CONFIRM_LABEL, PHOTO_RULE_ACTIVATE_LABEL].includes(m.content.trim()))
    .map(m => m.content)
    .join(`\n\n${BRIEF_MESSAGE_SEPARATOR}\n`);
  // O briefing carrega a mensagem colada inteira. Com o cérebro global (com ou sem ficha) o [INTERNO] e o
  // [NÃO EXIBIR] saem dele AQUI, num ponto só, antes de chegar ao planner, ao pendingPlan e à fila, tanto no
  // fluxo com copy quanto no direto. O pipeline repete a mesma limpeza (briefForBrain) por segurança.
  const fullBrief = briefForBrain(rawBrief);

  // Fotos anexadas na conversa (já com URL do R2, ver handleUserMessageInner) —
  // o artista passa a poder usá-las de verdade no deck, igual um asset da marca.
  // Antes ficavam presas no chat, sem nenhum caminho até a geração.
  const attachmentImages = session.messages
    .filter(m => m.role === 'user')
    .flatMap(m => m.attachments ?? [])
    .filter(a => a.mimeType.startsWith('image/'))
    .filter((a): a is typeof a & { url: string } => typeof a.url === 'string')
    .slice(0, 6)
    .map(a => ({
      url: a.url,
      name: a.name,
      role: /mood\s*board|moodboard|refer[eê]ncia\s+visual/i.test(a.name) ? 'style-reference' as const : 'content-asset' as const,
    }));

  // Fluxo copy-first: com copy oficial na conversa (colada ou anexo de texto),
  // o roteiro é planejado ANTES e pausado para aprovação — a geração cara só
  // roda depois do "aprovar". Sem copy, o fluxo direto continua o mesmo.
  const sourceCopy = extractSourceCopy(session.messages);
  if (sourceCopy) {
    await planAndAskApproval(sessionId, session, format, fullBrief, sourceCopy, aspectRatio, attachmentImages);
    return;
  }

  // Sem copy não há roteiro aprovado: o que sobrou de uma geração anterior não vale para esta.
  await updateSession(sessionId, { phase: 'ready', workerStatus: 'running', activeQuestion: null, lastApprovedSkeleton: null });
  const updated = await getSession(sessionId);
  if (updated) emitSessionState(sessionId, updated);

  // Enfileira a geração (durável, com retry) — não bloqueia o stream. O erro
  // aqui é só de enfileiramento (ex.: Redis fora); falhas da geração em si são
  // tratadas no worker (queue.ts) e notificadas via ws.
  await enqueuePipelineOrFailSession({ sessionId, brief: fullBrief, format, generateStyleProofOnly: isProof, attachmentImages, aspectRatio, imagePreference }, 'nova geração');
}

// ── Ajuste cirúrgico de slides (preserva o design existente) ──────────────────

/**
 * O que aconteceu com o `[EDIT]`. O chamador precisa saber a DIFERENÇA entre "não há
 * arte ainda" e "havia arte e a edição falhou" — antes ele não sabia, e o custo disso
 * era o produto mentir: a IA dizia "vou ajustar" e nada acontecia, em silêncio.
 *
 * - `sem-arte`  → ainda não existe deck; é legítimo cair para geração.
 * - `editado`   → aplicado e persistido.
 * - `falhou`    → havia arte e não deu. Diga a verdade. NUNCA regenerar por baixo dos
 *                 panos: refazer um deck que a pessoa não pediu para refazer é pior do
 *                 que não fazer nada.
 */
type ResultadoEdicao =
  | { outcome: 'sem-arte' }
  | { outcome: 'editado'; changed: number }
  | { outcome: 'falhou'; motivo: string };

/**
 * Edita slides de um deck (`html-design`) a partir de instruções em linguagem natural.
 * Via `editHtmlSlide`.
 *
 * Fonte de verdade é o POST, não `session.currentDesign`: o Redis expira, e o
 * `currentDesign` volta vazio na reconexão. Editar a partir dele daria
 * "não há arte" para um deck que existe.
 */
async function applySlideEdits(
  sessionId: string,
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>,
  rawPayload: string,
): Promise<ResultadoEdicao> {
  let payload: { edits?: Array<{ index?: number; instruction?: string }> };
  try {
    payload = JSON.parse(rawPayload);
  } catch {
    return { outcome: 'falhou', motivo: 'não entendi quais slides ajustar' };
  }

  const edits = (Array.isArray(payload.edits) ? payload.edits : [])
    .map((e) => ({
      index: Math.max(0, Number(e?.index) || 0),
      instruction: typeof e?.instruction === 'string' ? e.instruction.trim() : '',
    }))
    .filter((e) => e.instruction.length > 0);

  if (edits.length === 0) return { outcome: 'falhou', motivo: 'não entendi o que mudar' };

  // A linha do Prisma fica com o tipo dela (para `id`/`brand`); o `mergeSlidesIntoPost`
  // serve só para reidratar o `content` com os slides da tabela relacional — que é onde
  // eles realmente vivem (o blob não os guarda).
  const postRow = await prisma.post.findFirst({
    where: { content: { path: ['sessionId'], equals: sessionId } },
    include: { brand: true, slides: { orderBy: { position: 'asc' } } },
    orderBy: { createdAt: 'desc' },
  });
  if (!postRow) return { outcome: 'sem-arte' };

  const content = (mergeSlidesIntoPost(postRow).content ?? null) as {
    kind?: string;
    width?: number;
    height?: number;
    fontFaces?: unknown;
    slides?: HtmlDesignSlide[];
  } | null;

  const isHtml = content?.kind === 'html-design' && Array.isArray(content.slides) && content.slides.length > 0;
  if (!isHtml) {
    return { outcome: 'sem-arte' };
  }
  const htmlSlides = content!.slides!;
  const total = htmlSlides.length;
  const ownFonts = [...new Set(parseFontRefs(content?.fontFaces).map((f) => f.family))];

  // Congela o design de ANTES da IA mexer — depois do loop o estado anterior não
  // existe em lugar nenhum. Uma vez só, cobrindo o turno inteiro.
  try {
    await snapshotPost(postRow.id, {
      source: 'AI',
      label: `Antes da IA ajustar o design: "${edits.map((e) => e.instruction).join('; ').slice(0, 100)}"`,
    });
  } catch (err) {
    // Não derruba a edição por causa do histórico, mas o usuário perde o ponto de volta.
    logger.error('Falha ao versionar o design antes da edição por IA', { error: (err as Error).message });
  }

  await updateSession(sessionId, { phase: 'revising', workerStatus: 'running', activeQuestion: null });
  const revising = await getSession(sessionId);
  if (revising) emitSessionState(sessionId, revising);

  const brand = postRow.brand as { slug?: string; name?: string; colors?: string[]; primaryFonts?: string[]; guidelines?: string | null; agentPrompt?: string | null } | null;
  const brandColors = brand?.colors ?? [];
  const editBrainActive = brand?.slug ? await isBrainActiveForBrand(brand.slug) : false;
  const editAgentPrompt = [
    brand?.agentPrompt ?? undefined,
    editBrainActive
      ? 'REGRAS DO CÉREBRO DO DESIGNER: preserve literalmente o texto aprovado existente no slide (só altere texto se a instrução pedir explicitamente); mantenha espaços de foto reservados com data-photo-slot e jamais invente URLs de fotos.'
      : undefined,
  ].filter(Boolean).join('\n\n') || undefined;

  // Envelope leve do delta: o front (useFabricaWs) acumula os slides por índice e só
  // reseta o acúmulo se o `postId` mudar. Emitindo com o postId do próprio deck, o
  // preview troca SÓ o slide editado, ao vivo — sem uma linha de frontend.
  const envelopeDelta = {
    ...(content as Record<string, unknown>),
    postId: postRow.id,
    slides: [] as unknown[],
  };

  // editHtmlSlide precisa de um gerador de texto; usa o mesmo caminho com retry
  // do resto do produto (tier estética preservada pelo preferredModel).
  // O ajuste usa o modelo em que a peça foi gerada, para o slide editado não destoar dos outros.
  const editModel = artistModelFor(session.artistChoice);
  const generateText = async (systemInstruction: string, userPrompt: string): Promise<string> => {
    const response = await generateWithRetry(getGeminiClient(), {
      model: editModel,
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        maxOutputTokens: 16384,
        ...(config.geminiThinkingBudget >= 0 ? { thinkingConfig: { thinkingBudget: config.geminiThinkingBudget } } : {}),
      },
    }, editModel);
    return response.text ?? '{}';
  };

  let changed = 0;
  let completedEdits = 0;
  const falhas: string[] = [];
  const EDIT_CONCURRENCY = Math.min(2, edits.length);
  let editCursor = 0;

  await Promise.all(Array.from({ length: EDIT_CONCURRENCY }, async () => {
    while (editCursor < edits.length) {
      const { index, instruction } = edits[editCursor++]!;
      const idx = Math.min(index, total - 1);

      try {
        const slide = htmlSlides[idx];
        if (!slide) continue;
        const novo = await editHtmlSlide(generateText, {
          slide,
          instruction,
          brand: {
            name: brand?.name ?? '',
            colors: brandColors,
            primaryFonts: brand?.primaryFonts ?? [],
            ownFonts,
            guidelines: brand?.guidelines ?? undefined,
            agentPrompt: editAgentPrompt,
          },
          width: content?.width ?? 1080,
          height: content?.height ?? 1080,
        }, extractJsonObject);

        completedEdits++;
        ws.progress(sessionId, 40 + Math.round((completedEdits / edits.length) * 50), `Ajustando slide ${idx + 1}...`);

        if (!novo.html.trim()) {
          falhas.push(`slide ${idx + 1}`);
          continue;
        }

        htmlSlides[idx] = novo;
        changed++;
        ws.designSlide(sessionId, { index: idx, total, slide: novo, envelope: envelopeDelta });
      } catch (err) {
        completedEdits++;
        falhas.push(`slide ${idx + 1}`);
        logger.error('Edição de slide por IA falhou', { slide: idx + 1, error: (err as Error).message });
      }
    }
  }));

  if (changed === 0) {
    await updateSession(sessionId, { phase: 'done', workerStatus: 'idle' });
    const parado = await getSession(sessionId);
    if (parado) emitSessionState(sessionId, parado);
    return { outcome: 'falhou', motivo: 'não consegui traduzir o pedido numa alteração válida' };
  }

  // Persiste: os slides vão para a tabela relacional e SAEM do blob. Gravar o blob com
  // os slides dentro faria o `mergeSlidesIntoPost` sobrescrever esta edição com os
  // slides antigos na próxima leitura.
  try {
    await persistPostContent(postRow.id, content);
  } catch (err) {
    logger.error('Falha ao persistir a edição no Post', { error: (err as Error).message });
  }

  // Espelha no Redis (preview/reconexão) — set_design faz o broadcast do design cheio.
  try {
    await executeTool('set_design', { pages: [content] }, sessionId, session.currentDesign);
  } catch (err) {
    logger.error('Falha ao espelhar o design editado na sessão', { error: (err as Error).message });
  }

  await updateSession(sessionId, { phase: 'done', workerStatus: 'done' });
  const done = await getSession(sessionId);
  if (done) emitSessionState(sessionId, done);

  const resumo = `\n\n*Ajustei ${changed} slide${changed > 1 ? 's' : ''} e mantive o resto do design intacto.*\n`;
  const aviso = falhas.length > 0
    ? `\n*Não consegui aplicar o pedido em: ${falhas.join(', ')}. Tente descrever de outro jeito.*\n`
    : '';
  narrar(sessionId, resumo + aviso);

  return { outcome: 'editado', changed };
}

// ── Geração de Imagem Avulsa (Rascunho) ───────────────────────────────────────

/**
 * Recusa a imagem pedida pelo chat quando a regra de foto real vale. Mostra no mesmo cartão de
 * proposta que a pessoa já conhece (a tela só atualiza um cartão que já começou), com o motivo e o
 * caminho certo, em vez de gerar em silêncio ou sumir sem resposta.
 */
function refuseImageGeneration(sessionId: string, payload: string): void {
  let id = randomUUID().slice(0, 8);
  let prompt = '';
  try {
    const data = JSON.parse(payload);
    if (typeof data.id === 'string' && data.id) id = data.id;
    if (typeof data.prompt === 'string') prompt = data.prompt;
  } catch {
    // JSON inválido: ainda assim a pessoa merece a explicação.
  }
  ws.emit(sessionId, 'image:proposal:start', { id, prompt });
  ws.emit(sessionId, 'image:proposal:error', {
    id,
    message:
      'Com a regra de foto real ativa eu não gero imagens (nem foto, nem pessoa, nem cenário). ' +
      'Envie a foto real pela biblioteca do projeto ou anexe aqui na conversa; onde faltar, a área fica reservada na arte.',
  });
}

async function handleImageGeneration(
  sessionId: string,
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>,
  payload: string,
): Promise<void> {
  let prompt: string;
  let id: string;
  try {
    const data = JSON.parse(payload);
    prompt = data.prompt;
    id = data.id || randomUUID().slice(0, 8);
    if (!prompt) throw new Error('Sem prompt');
  } catch {
    logger.warn('JSON inválido na tag GENERATE_IMAGE', { payload });
    return;
  }

  // Avisa o cliente que começou a gerar
  ws.emit(sessionId, 'image:proposal:start', { id, prompt });

  try {
    const brandName = session.brandSlug;
    // 1080x1080 padrão para rascunhos de chat
    const result = await generatePhotoBuffer(prompt, brandName, 1080, 1080);
    if (!result) {
      throw new Error('Falha na geração (modelo retornou null ou estourou teto)');
    }

    const filename = `chat-gen-${id}.png`;
    const url = await uploadFileToR2(result.buffer, filename, result.mimeType, `brands/${session.brandSlug}/chat-attachments`);

    ws.emit(sessionId, 'image:proposal:done', { id, prompt, url });
  } catch (err) {
    logger.error('Erro na geração de imagem avulsa', { error: (err as Error).message });
    ws.emit(sessionId, 'image:proposal:error', { id, message: (err as Error).message });
  }
}
