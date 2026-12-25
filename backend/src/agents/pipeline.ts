import { randomUUID } from 'crypto';
import type { Prisma } from '@prisma/client';
import prisma from '../infra/prisma.js';
import { getSession, updateSession } from '../studio/sessionStore.js';
import { updateBrandMemory, getBrandMemory } from '../brand/memoryStore.js';
import { ws } from '../infra/websocket.js';
import { buildBrandContextSummary, resolveBrandContext } from '../brand/brandContext.js';
import {
  buildPipelineBrainContext,
  checkApprovedText,
  correctTextDivergences,
  fontSubstitutionNotice,
  computeFinalGate,
  reviewRejectionBlock,
  formatTextConflict,
  extractOverflowSlides,
  hasApprovedText,
  isBrainOnWithoutProfile,
  isGlobalBrainEnabled,
  loadBrainLayersStrict,
  briefForBrain,
  parseCopyBlocks,
  profileStyleReferences,
  REAL_PHOTO_RULE_PROMPT,
  officialFontsFor,
  textIssuesToDeviations,
} from '../designerBrain/index.js';
import type { TextIssue } from '../designerBrain/index.js';
import { executeTool } from './tools/index.js';
import { runPlanner, MAX_SLIDES, type SlideSkeletonItem } from './planner/index.js';
import { runHtmlReviewer } from './reviewer/index.js';
import { runReviewCorrectionRound } from './reviewer/correctionRound.js';
import { withScreenBrief } from '../design/briefScreens.js';
import type { ReviewResult } from './reviewer/index.js';
import { editHtmlSlide, generateHtmlDesignBatched, type HtmlDesignSlide } from '../design/htmlDesign.js';
import { deriveDeckName } from '../design/deckName.js';
import { measureDeck, measuredSummary, measuredToDeviations } from '../design/measuredQa.js';
import { onlyProvidedAssets } from '../designerBrain/index.js';
import { resolveIdentitySource } from '../designerBrain/identitySource.js';
import { normalizeEmptyPhotoSlots } from '../design/photoSlot.js';
import { resolveCanvasSize, resolvePostType, type DesignFormat } from '../design/canvasSize.js';
import { autoFrameSlidePhotos } from '../design/photoFraming.js';
import { resolveFontRefs, toDataUriFaces } from '../brand/customFonts.js';
import { syncPostSlides } from '../design/postHelper.js';
import { researchBrand, type VisualRef } from '../studio/brandResearch.js';
import { resolveSlideImages, resolveImageCandidateDecisions, type AmbiguousImageCandidate, type ResolvedSlideImage } from '../media/imageResolver.js';
import { buildSlidesHtmlBlob, detectAssetUrlsInHtml, mergeUsedAssetUrls } from '../media/assetUsage.js';
import { humanizeGeminiError } from '../ai/geminiRetry.js';
import { artistModelFor, type ArtistChoice } from '../ai/artistModel.js';
import { extractJsonObject } from '../infra/jsonHelper.js';
import { getGeminiClient } from '../ai/geminiClient.js';
import { r2KeyFromUrl } from '../infra/r2.js';
import { config } from '../config.js';
import { generateWithRetry } from '../ai/geminiRetry.js';
import { runWithAiContext, enrichAiContext, getAiContext } from '../ai/aiContext.js';
import { openRun, closeRun } from '../ai/generationTracing.js';
import { logger } from '../infra/logger.js';
import {
  consumePendingAdvice,
  listAdvice,
  pruneAdvice,
  settleAdviceWhenIdle,
  ADVICE_SCOPE_CHAT,
  adviceLines,
} from '../studio/advice.js';
import { isInterruptRequested, markInterruptStopped } from '../studio/interrupt.js';

async function loadStyleReferenceParts(
  images: Array<{ url: string; name: string; role?: 'style-reference' | 'content-asset' }> | undefined,
  brandSlug: string,
  /** URLs já conferidas contra a biblioteca do projeto (manual visual e moodboard da ficha). */
  trustedUrls: ReadonlySet<string> = new Set(),
) {
  if (!config.r2PublicUrl.trim()) return [] as Array<{ text?: string; inlineData?: { mimeType: string; data: string } }>;
  const refs = (images ?? []).filter((image) => image.role === 'style-reference').slice(0, 5);
  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
  for (const ref of refs) {
    // Somente anexos de chat deste bucket/marca, ou arquivos da biblioteca do projeto já conferidos
    // (ficha); URLs arbitrárias não viram fetch do servidor.
    const r2Key = r2KeyFromUrl(ref.url);
    if (!trustedUrls.has(ref.url) && !r2Key?.startsWith(`brands/${brandSlug}/chat-attachments/`)) continue;
    try {
      const response = await fetch(ref.url, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) continue;
      const mimeType = response.headers.get('content-type')?.split(';')[0]?.trim() ?? '';
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) continue;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 8 * 1024 * 1024) continue;
      parts.push({ text: `Moodboard de referência visual: ${ref.name}. Use somente para direção de arte, paleta, composição e tipografia; nunca insira esta imagem no slide.` });
      parts.push({ inlineData: { mimeType, data: bytes.toString('base64') } });
    } catch (error) {
      logger.warn('Não foi possível carregar moodboard para referência multimodal', { name: ref.name, error: (error as Error).message });
    }
  }
  return parts;
}
// Extrai uma contagem de slides pedida no brief ("de 200 slides", "50 lâminas",
// "30 páginas"). Clampa ao teto de sanidade. Retorna undefined se não citada.
export function parseRequestedSlideCount(brief: string): number | undefined {
  const m = brief.match(/(\d{1,4})\s*(slides?|l[aâ]minas?|p[aá]ginas?|telas?|cards?)/i);
  if (!m) return undefined;
  const n = parseInt(m[1]!, 10);
  if (!Number.isFinite(n) || n < 1) return undefined;
  return Math.min(n, MAX_SLIDES);
}

export { resolveCanvasSize } from '../design/canvasSize.js';

/**
 * Amarra o run do pipeline ao Post recém-criado — reaproveitando o run IMPLÍCITO
 * que researchBrand/runPlanner já podem ter aberto, em vez de abrir um segundo.
 *
 * researchBrand e runPlanner rodam ANTES de o Post existir. Cada chamada deles
 * passa por generateWithRetry → ensureRun(), que abre um GenerationRun com
 * `postId` ainda undefined (ctx.postId só é setado aqui embaixo). Se, depois do
 * Post nascer, a gente chamasse openRun() de novo, abriria um SEGUNDO run e
 * sobrescreveria ctx.runId — o implícito ficava órfão, RUNNING para sempre, e
 * os tokens do planner e da pesquisa (uns 2%-10% do custo de um deck típico)
 * nunca entravam no "Custo estimado": estimatePostCost só soma runs COM postId
 * (rota GET /api/posts/:id/cost filtra `where: { postId }`).
 *
 * Reaproveitar em vez de reabrir resolve os dois problemas de uma vez: o run
 * ganha o postId (passa a aparecer na conta do deck) e continua sendo o MESMO
 * id que o runPipeline fecha no final — sem run zumbi.
 */
export async function attachRunToPost(
  implicitRunId: string | undefined,
  data: { postId: string; brandSlug: string; sessionId: string; brief: string; format: string; aspectRatio?: string },
): Promise<string | null> {
  if (implicitRunId) {
    await prisma.generationRun.update({
      where: { id: implicitRunId },
      data: { postId: data.postId, brief: data.brief, format: data.format, aspectRatio: data.aspectRatio },
    }).catch((err) => {
      logger.warn('Falha ao reaproveitar o run implícito do planner/pesquisa (fail-open)', {
        runId: implicitRunId, postId: data.postId, error: (err as Error).message,
      });
    });
    return implicitRunId;
  }

  return openRun({
    brandSlug: data.brandSlug,
    postId: data.postId,
    sessionId: data.sessionId,
    requestId: data.sessionId,
    feature: 'pipeline',
    brief: data.brief,
    format: data.format,
    aspectRatio: data.aspectRatio,
  });
}

export interface PipelineParams {
  sessionId: string;
  /** A pessoa ativou a IA nativa na mensagem que pediu esta geração. Preenchido no enfileiramento. */
  nativeAi?: boolean;
  /**
   * Opção de modelo da arte desta peça ('padrao' | 'alternativo'), decidida no enfileiramento
   * (queue.ts). Ausente = o modelo de sempre.
   */
  artistChoice?: ArtistChoice;
  brief: string;
  format: DesignFormat;
  /** Identidade do Post, gerada no ENFILEIRAMENTO (queue.ts). Antes nascia
   *  dentro do run: um retry do job (crash/restart no meio) criava um post
   *  DUPLICADO e deixava o anterior zumbi em GENERATING. Com o id no job, o
   *  retry continua exatamente no mesmo post. */
  postId?: string;
  imagePreference?: 'force-ai' | 'unsplash' | 'unsplash-remix';
  /** Roteiro PRÉ-APROVADO pelo usuário no chat (fluxo copy-first): quando
   *  presente, o pipeline NÃO replaneja — gera exatamente estes slides, com a
   *  copy verbatim que cada item carrega. */
  approvedSkeleton?: SlideSkeletonItem[];
  /** Copy oficial completa (para o planner, quando não há roteiro aprovado). */
  sourceCopy?: string;
  /** Se true, o pipeline gera apenas a capa (Slide 0) e pausa aguardando aprovação visual. */
  generateStyleProofOnly?: boolean;
  /** Se true, o pipeline retoma a geração de uma pausa de estilo (gerando do Slide 1 em diante). */
  resumeFromStyleProof?: boolean;
  /** Fotos que o usuário anexou no chat desta sessão (já com URL do R2) — o
   *  artista as recebe igual a um asset da marca, podendo embutir de verdade. */
  attachmentImages?: Array<{ url: string; name: string; role?: 'style-reference' | 'content-asset' }>;
  /** Proporção do Design (1:1 default) — "16:9"/"1:1"/"4:5"/"3:4"/"9:16". Ignorado
   *  para apresentação (sempre 16:9). */
  aspectRatio?: string;
  /** Se true, o pipeline retoma de uma pausa de bundle de imagens ambíguas — não
   *  chama resolveSlideImages de novo (evitaria um novo call de decisão não-
   *  determinístico), só aplica imageCandidateDecision sobre os candidatos que
   *  já estavam pendentes. */
  resumeFromImageApproval?: boolean;
  /** Decisão do usuário sobre o bundle de candidatos ambíguos (ver
   *  pendingImageCandidates em lib/redis.ts) — só usado com resumeFromImageApproval. */
  imageCandidateDecision?: {
    decision: 'accept' | 'regenerate';
    candidates: AmbiguousImageCandidate[];
  };
}

/** Onde uma geração parou a pedido do usuário ("Pausar e enviar"). */
export interface PipelineInterruption {
  /** Legível, no formato "antes do lote 4 de 10" / "antes do revisor". */
  stage: string;
  /** Slides que já estavam prontos e foram MANTIDOS no deck. */
  slidesKept: number;
  /** Total planejado (0 quando parou antes de haver plano). */
  total: number;
}

export interface PipelineOutcome {
  interrupted?: PipelineInterruption;
}

/**
 * Como o run interrompido é fechado. O schema não tem CANCELLED em GenerationStatus
 * e não pode ser alterado aqui, então o run fecha COMPLETED com `error` preenchido:
 *  - FAILED estaria errado: nada falhou, o usuário pediu para parar, e o que já
 *    foi gerado está salvo e íntegro. Marcar FAILED sujaria qualquer métrica de
 *    falha e o "custo por deck" trataria um run bom como perdido;
 *  - COMPLETED puro esconderia que foi interrompido. O prefixo fixo abaixo
 *    permite achar esses runs com um filtro em `error` (começa com o prefixo), sem migration.
 */
export const INTERRUPTED_RUN_PREFIX = 'interrompida_pelo_usuario';

export function describeInterruptedRun(i: PipelineInterruption): string {
  const progresso = i.total > 0 ? `; ${i.slidesKept} de ${i.total} slides mantidos` : '';
  return `${INTERRUPTED_RUN_PREFIX}: ${i.stage}${progresso}`;
}

export async function runPipeline(params: PipelineParams): Promise<void> {
  const { sessionId } = params;

  const session = await getSession(sessionId);
  if (!session) {
    logger.error('Sessão não encontrada', { sessionId, feature: 'pipeline' });
    return;
  }

  // Abre o contexto: daqui para baixo, todo log e toda chamada de IA (planner,
  // lotes, reviewer) sabem de que marca e de que sessão são, sem receber parâmetro.
  return runWithAiContext(
    {
      sessionId,
      brandSlug: session.brandSlug,
      feature: 'pipeline',
      requestId: sessionId,
      postId: params.postId,
      nativeAi: params.nativeAi === true,
    },
    async () => {
      // Quem ABRE o run é o runPipelineInner, logo depois de criar o Post — antes
      // disso a FK `GenerationRun.postId` não fecha. Aqui só o fechamento: o id
      // volta pelo AiContext, que é o mesmo objeto dentro deste escopo.
      try {
        const outcome = await runPipelineInner(params, session);
        // COMPLETED aqui significa "o pipeline retornou sem lançar". Falha que o
        // runPipelineInner trata por dentro (ws.error e retorno normal) não vira
        // FAILED — quem quiser esse detalhe olha o `error` dos steps.
        // Interrompido a pedido do usuário também retorna sem lançar; o motivo vai
        // no `error` (ver describeInterruptedRun para o porquê de não ser FAILED).
        const runId = getAiContext().runId;
        if (runId) {
          await closeRun(runId, outcome?.interrupted
            ? { status: 'COMPLETED', error: describeInterruptedRun(outcome.interrupted) }
            : { status: 'COMPLETED' });
        }
        // O trabalho acabou (o estado da sessão já reflete isso): o que ficou
        // pendente não tem mais quem consuma e volta ao autor. Na interrupção NÃO
        // varre: quem pediu a parada leva as pendentes junto com a mensagem
        // (agents/brain/adviceHandlers.ts) — expirá-las aqui as devolveria ao campo
        // de texto de quem acabou de mandar uma mensagem por cima.
        if (!outcome?.interrupted) await settleAdviceWhenIdle(sessionId, 'ended');
      } catch (error) {
        const runId = getAiContext().runId;
        if (runId) {
          await closeRun(runId, {
            status: 'FAILED',
            error: error instanceof Error ? error.message : String(error),
          });
        }
        // Parada dura (botão "Parar geração"): o workerStatus já foi zerado por quem
        // pediu, então é seguro devolver as pendentes. Outras falhas podem ser
        // retentadas pelo BullMQ; quem varre nesse caso é o worker, só na tentativa final.
        if (error instanceof Error && error.message === 'Generation cancelled by user') {
          await settleAdviceWhenIdle(sessionId, 'ended');
        }
        throw error;
      }
    },
  );
}

async function runPipelineInner(
  params: PipelineParams,
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>,
): Promise<PipelineOutcome | void> {
  const { sessionId, format } = params;

  // ── Carregar contexto canônico da marca ─────────────────────────────────────
  let brand;
  try {
    brand = await resolveBrandContext(session.brandSlug);
  } catch (error) {
    ws.error(sessionId, error instanceof Error ? error.message : 'Marca não encontrada');
    await updateSession(sessionId, { phase: 'error', workerStatus: 'error' });
    return;
  }

  // Preferências que a IA aprendeu no chat desta marca (skill updateBrandMemory).
  // Antes só eram gravadas, nunca lidas de volta — o usuário "ensinava" uma regra
  // e ela nunca mudava a próxima geração.
  const brandMemory = await getBrandMemory(session.brandSlug).catch(() => null);
  const learnedPreferences = brandMemory?.preferences;
  const learnedPreferencesText = learnedPreferences && Object.keys(learnedPreferences).length > 0
    ? `Regras aprendidas sobre esta marca em conversas anteriores (respeite):\n${Object.entries(learnedPreferences).map(([k, v]) => `- ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n')}`
    : '';

  // Cérebro do Designer em camadas: GLOBAL, ligado em todo projeto, com ou sem ficha salva (e só na saída de
  // emergência DESIGNER_BRAIN_GLOBAL=off volta a depender de ficha ou de DESIGNER_BRAIN_BRANDS).
  // Ligado, o contexto legado (resumo + regras aprendidas no chat) dá lugar às camadas
  // global → projeto → modo: a memória do projeto é a do cadastro, e o chat não a reescreve.
  // A ficha salva do projeto é de onde ele lê as regras da marca; sem ficha, a memória é a que o
  // resolveProjectMemory achar (instruções do agente ou seed) e o que falta vira pendência, sem a IA preencher nada.
  // Num desdobramento a ficha é a da base, e o que muda vem como camada de collab.
  // Falha de LEITURA da ficha não é "sem ficha": um projeto que tem ficha não pode seguir em silêncio sem ela.
  // Para com erro visível e pede para tentar de novo. Tabela ou coluna inexistente (P2021/P2022: migrations parciais) é a
  // exceção: não há ficha para perder, e loadBrainLayersStrict a trata como sem ficha, com aviso no log.
  let layers: Awaited<ReturnType<typeof loadBrainLayersStrict>>;
  try {
    layers = await loadBrainLayersStrict(session.brandSlug);
  } catch (error) {
    logger.error('Falha ao ler a ficha do projeto: geração interrompida', {
      sessionId,
      brandSlug: session.brandSlug,
      error: error instanceof Error ? error.message : String(error),
      feature: 'pipeline',
    });
    ws.error(sessionId, 'Não consegui ler a ficha deste projeto agora, então não gerei nada. Tente de novo em instantes.');
    await updateSession(sessionId, { phase: 'listening', workerStatus: 'idle' });
    return;
  }
  const savedProfile = layers?.projectProfile ?? null;
  const designerBrainOn = layers !== null || isBrainOnWithoutProfile(session.brandSlug);
  // Fonte única da identidade: com a ficha preenchida, cores e fontes vêm dela (o cadastro só completa o que falta).
  const identity = resolveIdentitySource({ colors: brand.colors, primaryFonts: brand.primaryFonts }, savedProfile, designerBrainOn);
  // Regra de foto real (Cérebro de IA §5): estrutural, vale para todo projeto. Ligada pelo cérebro OU
  // pela pessoa, que a ativa/confirma no chat antes de gerar; não depende de o projeto ter ficha.
  const photoRuleOn = designerBrainOn || session.photoRule === 'on';
  // Status por bloco: só o aprovado (e o em revisão, como rascunho) vira texto de slide.
  const copy = designerBrainOn ? parseCopyBlocks(params.sourceCopy) : null;
  const sourceCopy = copy?.hasMarkers ? copy.copyForSlides : params.sourceCopy;
  // O briefing da conversa carrega a mensagem colada inteira: sem isto o [INTERNO]/[NÃO EXIBIR] chegaria ao
  // planner e ao artista por ele, mesmo depois de sair da copy. Vale para todo projeto com o cérebro global
  // ligado, com ou sem ficha (a saída de emergência DESIGNER_BRAIN_GLOBAL=off segue como antes). É a mesma
  // regra (briefForBrain) que o chat já aplicou antes de planejar e enfileirar; repetir é inofensivo.
  const brief = briefForBrain(params.brief);
  // Sem texto aprovado o cérebro não tem o que reproduzir literalmente, e o modelo preenche o
  // vazio com texto inventado (visto em geração real: biografia, tópicos e botões que ninguém
  // escreveu). Melhor parar e pedir o texto do que entregar texto que a marca nunca aprovou.
  if (designerBrainOn && !hasApprovedText({ sourceCopy, approvedSkeleton: params.approvedSkeleton })) {
    ws.error(
      sessionId,
      'Esta marca só gera com texto aprovado. Envie o texto de cada slide (a copy) e eu o distribuo sem alterar nenhuma palavra.',
    );
    await updateSession(sessionId, { phase: 'listening', workerStatus: 'idle' });
    return;
  }
  let brandContext: string;
  let brainPending: string[] = [];
  let fontNoticeText: string | null = null;
  if (designerBrainOn) {
    try {
      const brain = buildPipelineBrainContext({
        brand,
        profile: savedProfile,
        projectName: layers?.projectName,
        collab: layers?.collab,
        // Cérebro global: projeto sem memória nenhuma não é erro, segue com o resumo do cadastro e a pendência.
        fallbackMemory: isGlobalBrainEnabled() ? buildBrandContextSummary(brand) : undefined,
        textBlocks: copy?.blocks,
        format,
        aspectRatio: params.aspectRatio,
        pageCount: parseRequestedSlideCount(brief),
      });
      brandContext = brain.brandContext;
      brainPending = brain.pending;
      if (brain.pending.length > 0) {
        logger.info('Cérebro do Designer: informações ainda não definidas', { brandSlug: brand.slug, pending: brain.pending });
      }
    } catch (error) {
      // Configuração incompleta tem de aparecer: cair no contexto legado em silêncio
      // geraria a peça com as regras erradas sem ninguém saber.
      ws.error(sessionId, error instanceof Error ? error.message : 'Cérebro do Designer mal configurado');
      await updateSession(sessionId, { phase: 'error', workerStatus: 'error' });
      return;
    }
  } else {
    brandContext = [
      buildBrandContextSummary(brand),
      learnedPreferencesText,
      // Regra de foto real ativada no chat (sem o cérebro completo): o planner e o revisor também a
      // recebem. Sem isto o revisor reprovava a área de foto reservada como "placeholder vazio",
      // contradizendo a própria regra (visto no teste real na Assinatura).
      photoRuleOn
        ? `${REAL_PHOTO_RULE_PROMPT}\n\nÁreas de foto reservadas e vazias (elementos com data-photo-slot) são INTENCIONAIS: a foto entra depois, no editor. Não as trate como "placeholder" nem como peça incompleta, e não reprove por causa delas.`
        : '',
    ].filter(Boolean).join('\n\n');
  }

  await updateSession(sessionId, { phase: 'running', workerStatus: 'running' });
  const runningSession = await getSession(sessionId);
  if (runningSession) {
    ws.sessionState(sessionId, {
      phase: runningSession.phase,
      messages: runningSession.messages,
      currentDesign: runningSession.currentDesign,
      workerStatus: runningSession.workerStatus,
      reviewMode: runningSession.reviewMode,
    });
  }

  let currentPages = session.currentDesign;

  const checkCancelled = async () => {
    const s = await getSession(sessionId);
    if (!s || s.workerStatus !== 'running') {
      throw new Error('Generation cancelled by user');
    }
  };
  let reviewResult: ReviewResult | null = null;
  // O revisor falhou e o fail-safe aprovou: a peça segue, mas a pessoa precisa saber que ninguém a revisou.
  let reviewUnavailable = false;
  let researchedRefs: VisualRef[] = [];
  let researchSummary = '';

  const postId = params.postId ?? randomUUID();

  // ── Interrupção cooperativa ("Pausar e enviar") ─────────────────────────────
  // Objeto, e não `let`: o TS estreita uma variável atribuída só dentro de closure
  // para `null` e trataria toda checagem abaixo como código morto.
  const stop: { interruption: PipelineInterruption | null; postCreated: boolean } = {
    interruption: null,
    postCreated: false,
  };

  /** Há pedido de parada? Registra ONDE o pipeline viu (o primeiro ponto vence). */
  const stopRequested = async (stage: string): Promise<boolean> => {
    if (stop.interruption) return true;
    if (!(await isInterruptRequested(sessionId))) return false;
    stop.interruption = { stage, slidesKept: 0, total: 0 };
    return true;
  };

  /**
   * Fecha a geração parada ANTES de haver slides para salvar (planejamento, imagens):
   * o post já criado, sem nenhum slide, fica FAILED como na parada dura, e a sessão
   * volta a ouvir. Sem `session:state`: ele traz a lista de mensagens do servidor e
   * apagaria da tela a mensagem do usuário que motivou a parada, ainda não persistida.
   */
  const finishInterruptedEarly = async (): Promise<PipelineOutcome> => {
    const info = stop.interruption!;
    if (stop.postCreated) {
      // Retomada após a Amostra de Estilo: o slide 0 já existe e foi aprovado, o deck
      // continua utilizável (READY). Em qualquer outro caso ainda não há nenhum slide
      // — FAILED, igual à parada dura.
      await prisma.post.update({
        where: { id: postId },
        data: { status: params.resumeFromStyleProof ? 'READY' : 'FAILED' },
      }).catch(() => {});
    }
    await announceInterruption(info);
    return { interrupted: info };
  };

  const announceInterruption = async (info: PipelineInterruption): Promise<void> => {
    await updateSession(sessionId, { phase: 'listening', workerStatus: 'idle', activeQuestion: null });
    ws.interrupted(sessionId, { ...info, postId: stop.postCreated ? postId : undefined });
    // Só DEPOIS de o estado da sessão estar ocioso: quem espera (o handler da
    // mensagem) lê isto para abrir o turno seguinte já com a sessão consistente.
    await markInterruptStopped(sessionId, info);
  };

  // ── Orientações em tempo real ───────────────────────────────────────────────
  // Novo deck: some da lista o que era de decks anteriores; o deste (retry do job,
  // retomada após Amostra de Estilo) e as dadas no chat que originou a geração ficam.
  await pruneAdvice(sessionId, { keepScopes: [postId, ADVICE_SCOPE_CHAT] });
  // O que já valia para ESTE deck antes desta execução (retry, retomada): entra no
  // primeiro lote como se tivesse sido dito agora, senão uma retomada esqueceria
  // orientações já aplicadas.
  const carriedAdvice = (await listAdvice(sessionId))
    .filter((a) => a.status === 'applied' && a.scope === postId)
    .map((a) => a.text);
  // Tudo que está em vigor neste deck (carregado + aplicado agora): alimenta o revisor.
  const adviceInEffect: string[] = [...carriedAdvice];
  let carriedDelivered = false;

  // Geração de passo único: gera → revisa → para. NÃO regeramos automaticamente
  // a apresentação inteira. A análise do revisor é mostrada ao usuário, que
  // decide se aceita o design ou pede ajustes/refação no chat.
  await checkCancelled();
  if (await stopRequested('antes do planejamento')) return finishInterruptedEarly();
    // ── 1. Planner ────────────────────────────────────────────────────────────
    ws.progress(sessionId, 10, 'Planejando estrutura (Manager)...');

    const planBrief = brief;

    const skipResearch =
      Boolean(params.approvedSkeleton?.length) ||
      Boolean(params.resumeFromStyleProof) ||
      Boolean(params.resumeFromImageApproval) ||
      Boolean(designerBrainOn && savedProfile);

    if (!skipResearch) {
      ws.progress(sessionId, 15, 'Buscando referências visuais...');
      const research = await researchBrand(brand.name, planBrief, brandContext, brand.slug).catch(() => ({ summary: '', refs: [] }));
      researchSummary = research.summary;
      researchedRefs = research.refs;
    }

    const plannerBrandContext = [
      brandContext,
      researchSummary ? `Pesquisa de referências:\n${researchSummary.slice(0, 1600)}` : '',
      researchedRefs.length > 0
        ? `Referências visuais:\n${researchedRefs.map((ref) => `- ${ref.title}: ${ref.style} | Paleta: ${ref.palette.join(', ')}`).join('\n')}`
        : '',
    ].filter(Boolean).join('\n\n');

    // Contagem explícita pedida no brief (ex.: "apresentação de 200 slides").
    // Sem ela, o planner escolhe dentro da faixa heurística.
    const requestedCount = parseRequestedSlideCount(planBrief);

    await checkCancelled();
    if (await stopRequested('antes do planejamento')) return finishInterruptedEarly();
    ws.progress(sessionId, 20, 'Planejando estrutura lógica...');
    // Roteiro pré-aprovado (fluxo copy-first): o usuário JÁ viu e confirmou esta
    // estrutura no chat — replanejar aqui jogaria fora a aprovação.
    const skeleton: SlideSkeletonItem[] = params.approvedSkeleton?.length
      ? params.approvedSkeleton
      : await runPlanner({
          brief: planBrief,
          brandContext: plannerBrandContext,
          format,
          targetSlideCount: requestedCount,
          sourceCopy,
        }).catch((err) => {
          logger.error('Planner falhou; caindo na contagem de slides de fallback', { error: (err as Error).message });
          const count = requestedCount ?? (format === 'presentation' ? 6 : 4);
          return Array.from({ length: count }).map((_, i) => ({
            title: `Slide ${i + 1}`,
            goal: 'Apresentar conteúdo de marca',
            layout_type: i === 0 ? 'title-hero' : i === count - 1 ? 'closing' : 'content-split',
            order: i + 1,
          }));
        });

    const slideCount = skeleton.length;
    const { width, height } = resolveCanvasSize(format, params.aspectRatio);

    await checkCancelled();
    if (await stopRequested('antes de criar o deck')) {
      stop.interruption!.total = slideCount;
      return finishInterruptedEarly();
    }
    ws.progress(sessionId, 25, 'Inicializando design no banco de dados...');
    try {
      await prisma.post.create({
        data: {
          id: postId,
          brandId: brand.id,
          name: deriveDeckName(skeleton),
          // O deck nasce JÁ dentro da pasta escolhida na fábrica. Antes nascia solto e
          // o usuário tinha de ir arrastá-lo na galeria — na prática, deck gerado era
          // deck perdido. `null` = raiz, que segue sendo o default.
          folderId: session.folderId ?? null,
          type: resolvePostType(format),
          status: 'GENERATING',
          content: {
            kind: 'html-design',
            version: 1,
            width,
            height,
            fonts: ['Inter'],
          } satisfies Prisma.InputJsonValue,
          slides: {
            create: skeleton.map((item) => ({
              position: item.order - 1,
              contentJson: {},
              metadata: {
                title: item.title,
                goal: item.goal,
                layout_type: item.layout_type,
              } satisfies Prisma.InputJsonValue,
            })),
          },
        },
      });
      stop.postCreated = true;
    } catch (dbErr) {
      // Retry do job: o post da tentativa anterior já existe — seguimos NELE
      // (os writes incrementais são por postId+position e o update final idem).
      const updated = await prisma.post.update({
        where: { id: postId },
        data: { status: 'GENERATING' },
      }).catch(() => null);
      if (updated) {
        stop.postCreated = true;
        logger.warn('Post já existia (retry do job) — continuando no mesmo post', { postId });
      } else {
        logger.error('Falha ao pré-criar Post/Slides no banco', { error: (dbErr as Error).message });
      }
    }

    // ── Trace: o run nasce AQUI (ou é reaproveitado), e não no runPipeline ─────
    // Tentativa anterior sempre abria um run novo neste ponto, antes desta
    // criação do Post. `GenerationRun.postId` é FK para Post, e o Post ainda não
    // existia — toda abertura estourava com `GenerationRun_postId_fkey`, o
    // fail-open engolia, e o `runId` nulo levava junto o closeRun (o run ficava
    // RUNNING para sempre) e o brief/formato.
    //
    // Agora: se researchBrand/runPlanner (rodados ANTES do Post existir) já
    // abriram um run implícito via ensureRun(), reaproveitamos ele em vez de
    // abrir um segundo — ver attachRunToPost(). Depois do Post existir, a FK
    // fecha. O id vai para o AiContext, e o runPipeline o lê de volta no fim
    // para fechar o run.
    const runId = await attachRunToPost(getAiContext().runId, {
      postId,
      brandSlug: session.brandSlug,
      sessionId,
      // O briefing LIMPO: o texto de [INTERNO]/[NÃO EXIBIR] de qualquer projeto com o cérebro global (com ou sem ficha) não fica gravado no trace.
      brief,
      format: params.format,
      aspectRatio: params.aspectRatio,
    });
    if (runId) enrichAiContext({ runId });

    // ── 1.5. Imagens dos slides que pedem (reaproveita da biblioteca ou gera) ──
    await checkCancelled();
    if (await stopRequested('antes de gerar as imagens')) {
      stop.interruption!.total = slideCount;
      return finishInterruptedEarly();
    }
    let resolvedImages: Map<number, ResolvedSlideImage>;

    if (params.resumeFromImageApproval && params.imageCandidateDecision) {
      // Retomando de uma pausa de bundle: NÃO chama resolveSlideImages de novo —
      // isso rodaria decideImagePlan (LLM) outra vez e poderia produzir uma
      // decisão DIFERENTE da que o usuário já viu e aprovou. `skeleton` aqui já é
      // o approvedSkeleton com as imagens não-ambíguas do primeiro run — só falta
      // aplicar a escolha do usuário sobre os candidatos que ficaram pendentes.
      resolvedImages = await resolveImageCandidateDecisions(
        params.imageCandidateDecision.candidates,
        params.imageCandidateDecision.decision,
        { brandName: brand.name, width, height, brandId: brand.id, brandSlug: brand.slug, postId, imagePreference: params.imagePreference, realPhotosOnly: photoRuleOn },
      ).catch((err) => {
        logger.error('Falha ao aplicar decisão do bundle de imagens; seguindo sem essas imagens', { error: (err as Error).message });
        return new Map<number, ResolvedSlideImage>();
      });
    } else {
      const { resolved, pendingCandidates } = await resolveSlideImages({
        brandId: brand.id,
        brandSlug: brand.slug,
        libraryBrandIds: brand.libraryBrandIds,
        brandName: brand.name,
        brandColors: identity.colors,
        width,
        height,
        skeleton,
        postId,
        // Foto real é regra absoluta no cérebro: nada de pessoa gerada nem Unsplash. Só
        // reaproveita o que está na biblioteca ou deixa o slide sem imagem.
        allowGeneratedGraphics: photoRuleOn ? false : brand.presentationConfig?.allowGeneratedGraphics,
        onlyProvidedAssets: photoRuleOn,
        imagePreference: params.imagePreference,
      }).catch((err) => {
        logger.error('Resolução de imagens dos slides falhou; seguindo sem imagens geradas', { error: (err as Error).message });
        return { resolved: new Map<number, ResolvedSlideImage>(), pendingCandidates: [] as AmbiguousImageCandidate[] };
      });

      if (pendingCandidates.length > 0) {
        // Reaproveitamento "meio-termo" achado na biblioteca — não decide sozinho,
        // pausa e pede aprovação (mesmo padrão da Amostra de Estilo). O deck fica
        // em GENERATING; a geração só continua depois da resposta no chat.
        const enrichedSoFar = skeleton.map((item, index) => ({ ...item, ...resolved.get(index) }));
        await updateSession(sessionId, {
          phase: 'listening',
          workerStatus: 'idle',
          pendingImageCandidates: {
            format,
            aspectRatio: params.aspectRatio,
            postId,
            enrichedSkeleton: enrichedSoFar,
            candidates: pendingCandidates,
            brief,
            sourceCopy,
          },
          activeQuestion: {
            id: randomUUID(),
            kind: 'image-candidates',
            question: `Achei ${pendingCandidates.length === 1 ? 'uma foto' : `${pendingCandidates.length} fotos`} na biblioteca da marca que talvez sirva${pendingCandidates.length === 1 ? '' : 'm'} — mas não é uma correspondência óbvia. Quer usar ${pendingCandidates.length === 1 ? 'essa' : 'essas'} ou prefere que eu gere uma nova?`,
            previewImages: pendingCandidates.map((c) => ({ url: c.assetUrl, label: c.assetName })),
            options: [
              { id: 'aceitar-biblioteca', label: 'Usar as fotos da biblioteca', description: 'Reaproveita exatamente o que já foi sugerido acima' },
              { id: 'gerar-do-zero', label: 'Gerar novas fotos', description: 'Ignora essas sugestões e gera uma foto nova pra esses slides' },
            ],
            allowFreeform: false,
            allowSkip: false,
            mode: session.reviewMode,
            // Ponto de decisão do pipeline, não dúvida do modelo: fora do teto de
            // perguntas e do registro de decisões (studio/questionLedger.ts).
            source: 'system',
          },
        });
        const paused = await getSession(sessionId);
        if (paused) {
          // Inclui activeQuestion (o ws.sessionState mais abaixo, no final desta
          // função, não inclui — mas o handler do frontend lê data.activeQuestion
          // pra mostrar a pergunta ativa; sem isto o bundle não apareceria ao vivo).
          ws.sessionState(sessionId, {
            phase: paused.phase,
            messages: paused.messages,
            currentDesign: paused.currentDesign,
            workerStatus: paused.workerStatus,
            reviewMode: paused.reviewMode,
            activeQuestion: paused.activeQuestion,
          });
        }
        return;
      }

      resolvedImages = resolved;
    }

    const enrichedSkeleton = skeleton.map((item, index) => ({ ...item, ...resolvedImages.get(index) }));

    // ── 2. Geração HTML/CSS (modo nativo do modelo) ───────────────────────────
    await checkCancelled();
    if (await stopRequested('antes de gerar os slides')) {
      stop.interruption!.total = slideCount;
      return finishInterruptedEarly();
    }
    ws.progress(sessionId, 30, 'Gerando design...');

    try {
      const preferredModel = artistModelFor(params.artistChoice);

      // Persistência do preview parcial no Redis, COM THROTTLE. O transporte ao
      // vivo é por deltas WS (design:slide), mas quem sai e volta no meio da
      // geração re-hidrata via session:state, que lê currentDesign do Redis.
      // Gravamos no máximo ~1x/1.5s (e sempre no último slide) — restaura o
      // preview no reconnect sem voltar ao O(n²) de gravar todo slide.
      let lastCurrentDesignPersist = 0;

      logger.info('Diagnostico: Tamanhos dos inputs da geracao', {
        planBriefLength: planBrief?.length,
        skeletonLength: skeleton?.length,
        brandName: brand?.name,
        guidelinesLength: brand?.guidelines?.length,
        agentPromptLength: brand?.agentPrompt?.length,
        logoUrlLength: brand?.logoUrl?.length,
        visualMoodboardCount: (params.attachmentImages ?? []).filter((image) => image.role === 'style-reference').length,
      });

      // Fontes próprias da ficha (arquivo enviado à biblioteca): carregadas de verdade, e o artista as usa pelo nome.
      const fontRefs = savedProfile ? await resolveFontRefs(savedProfile.typography ?? [], brand.libraryBrandIds) : [];
      const ownFontFaces = await toDataUriFaces(fontRefs);
      // Uma família pode ter vários arquivos (pesos e itálico): o artista a recebe uma vez só.
      const ownFonts = [...new Set(fontRefs.map((r) => r.family))];

      // O manual visual, o moodboard e a referência das fontes da ficha chegam ao artista como IMAGEM.
      const profileRefs = designerBrainOn ? await profileStyleReferences(savedProfile, brand.libraryBrandIds) : [];
      const moodboardParts = await loadStyleReferenceParts(
        [...profileRefs, ...(params.attachmentImages ?? [])],
        brand.slug,
        new Set(profileRefs.map((r) => r.url)),
      );
      logger.info('Referências visuais enviadas ao artista', {
        brandSlug: brand.slug,
        daFicha: profileRefs.map((r) => r.name),
        imagensCarregadas: moodboardParts.filter((p) => p.inlineData).length,
      });
      const contentAssets = (params.attachmentImages ?? []).filter((image) => image.role !== 'style-reference');

      const batchSkeleton = params.generateStyleProofOnly
        ? enrichedSkeleton.slice(0, 1)
        : params.resumeFromStyleProof
          ? enrichedSkeleton.slice(1)
          : enrichedSkeleton;

      const design = await generateHtmlDesignBatched(
        async (systemInstruction, userPrompt) => {
          await checkCancelled();
          const response = await generateWithRetry(getGeminiClient(), {
            model: preferredModel,
            contents: moodboardParts.length
              ? [{ role: 'user', parts: [{ text: userPrompt }, ...moodboardParts] }]
              : userPrompt,
            config: {
              systemInstruction,
              responseMimeType: 'application/json',
              maxOutputTokens: 32768,
              // Limita o thinking para não estourar o orçamento e truncar o JSON.
              thinkingConfig: { thinkingBudget: config.geminiThinkingBudget },
            },
          }, preferredModel);
          // Diagnóstico: MAX_TOKENS => JSON truncado. Fica visível no log do worker.
          const finish = response.candidates?.[0]?.finishReason;
          if (finish && finish !== 'STOP') {
            logger.warn('Geração terminou sem STOP — o JSON pode vir truncado', { finishReason: finish, textLength: response.text?.length ?? 0 });
          }
          return response.text ?? '{}';
        },
        {
          prompt: planBrief,
          format,
          width,
          height,
          slideCount: batchSkeleton.length,
          brand: {
            name: brand.name,
            colors: identity.colors,
            primaryFonts: identity.primaryFonts,
            ownFonts,
            guidelines: brand.guidelines,
            agentPrompt: brand.agentPrompt,
            // Cérebro ligado: as camadas substituem diretrizes e instruções legadas no artista.
            designerBrain: designerBrainOn ? brandContext : undefined,
            // Sem o cérebro completo, a regra de foto real ativada no chat ainda chega ao artista.
            photoRule: photoRuleOn && !designerBrainOn,
            // Variantes oficiais do logo da ficha: o artista escolhe pela cor do fundo do slide.
            logoVariants: designerBrainOn && savedProfile?.logo?.files?.length
              ? savedProfile.logo.files.map((f) => ({ url: f.url, label: f.label ?? 'Logo', bgHex: f.bgHex, ink: f.ink, transparentUrl: f.transparentUrl }))
              : undefined,
            logoUrl: brand.logoUrl,
            // Fotos anexadas pelo usuário no chat entram JUNTO com os assets da
            // marca — o artista as trata igual, prefere a inventar foto de banco.
            assetUrls: [...contentAssets, ...(photoRuleOn ? onlyProvidedAssets(brand.assetUrls) : brand.assetUrls)],
            presentationConfig: brand.presentationConfig ?? undefined,
            // Com o cérebro ligado a memória do projeto é a do cadastro: o que o chat
            // "aprendeu" não a reescreve (isolamento entre projetos).
            learnedPreferences: designerBrainOn ? undefined : learnedPreferences,
          },
          skeleton: batchSkeleton,
        },
        extractJsonObject,
        // A cada slide pronto: transmite o delta (preview ao vivo) e emite
        // progresso na faixa 30%→80%. Com lotes paralelos os slides chegam fora
        // de ordem — por isso o progresso usa `completed` (monotônico), não index.
        async (partial, index, totalSlides, completed) => {
          await checkCancelled();
          const slide = partial.slides[index];

          // Envelope LEVE (sem o array de slides) — o front acumula os deltas e
          // reconstrói o mesmo envelope. Antes reescrevíamos/transmitíamos o
          // design inteiro a cada slide (O(n²) em Redis + WS); agora é O(1) por
          // slide. A persistência incremental fica na tabela relacional `slides`
          // (abaixo); o Redis currentDesign é gravado uma vez só, no fim.
          const envelope = {
            kind: 'html-design' as const,
            version: 1 as const,
            source: 'codegen' as const,
            // Identidade do deck: o front usa isto pra saber quando um novo deck
            // começa e resetar o acúmulo de slides (evita misturar com o anterior).
            postId,
            width: partial.width,
            height: partial.height,
            format: partial.format,
            fonts: partial.fonts,
            fontFaces: fontRefs,
            reasoning: partial.reasoning,
            slides: [] as unknown[],
          };
          const realIndex = params.resumeFromStyleProof ? index + 1 : index;
          const realTotal = params.resumeFromStyleProof ? totalSlides + 1 : totalSlides;
          ws.designSlide(sessionId, { index: realIndex, total: realTotal, slide, envelope });

          // Persistência incremental: salva o slide individual na tabela relacional.
          try {
            const existingSlide = await prisma.slide.findFirst({
              where: { postId, position: realIndex },
            });
            if (existingSlide) {
              await prisma.slide.update({
                where: { id: existingSlide.id },
                data: {
                  contentJson: slide as unknown as Prisma.InputJsonValue,
                },
              });
            } else {
              await prisma.slide.create({
                data: {
                  postId,
                  position: realIndex,
                  contentJson: slide as unknown as Prisma.InputJsonValue,
                  metadata: {},
                },
              });
            }
          } catch (slideDbErr) {
            logger.error('Falha ao salvar slide gerado', { slide: index + 1, error: (slideDbErr as Error).message });
          }

          // Persiste o preview parcial no Redis (throttled) para o reconnect.
          const now = Date.now();
          if (now - lastCurrentDesignPersist > 1500 || completed === totalSlides) {
            lastCurrentDesignPersist = now;
            const liveEnvelope = {
              ...envelope,
              slides: (partial.slides as unknown[]).filter(Boolean),
            };
            currentPages = [liveEnvelope] as unknown as typeof currentPages;
            await updateSession(sessionId, { currentDesign: currentPages }).catch((e) =>
              logger.error('Falha ao persistir preview parcial', { error: (e as Error).message }),
            );
          }

          ws.progress(
            sessionId,
            30 + Math.round((completed / totalSlides) * 50),
            `Gerando slide ${completed} de ${totalSlides}...`,
          );
        },
        {
          concurrency: config.generationConcurrency,
          // Ponto seguro de CONSUMO de orientações: o início de cada lote. Drena as
          // pendentes (atômico: já as marca aplicadas, com o lote onde entraram) e as
          // devolve ao gerador, que as injeta neste lote e nos seguintes.
          getPendingAdvice: async ({ batch, totalBatches }) => {
            const fresh = await consumePendingAdvice(sessionId, {
              stage: `lote ${batch} de ${totalBatches}`,
              scope: postId,
            });
            const texts = fresh.map((a) => a.text);
            adviceInEffect.push(...texts);
            // As já valendo antes desta execução (retry/retomada) entram uma vez só.
            if (!carriedDelivered) {
              carriedDelivered = true;
              return [...carriedAdvice, ...texts];
            }
            return texts;
          },
          // Ponto seguro de PARADA: o limite entre lotes.
          shouldStop: async ({ batch, totalBatches }) =>
            stopRequested(`antes do lote ${batch} de ${totalBatches}`),
        },
      );

      // Texto aprovado × texto do slide, ANTES do envelope e do revisor: o slide que diverge volta
      // ao artista (no máximo 2 rodadas) e o revisor e o usuário já veem o deck corrigido. É código,
      // não prompt: o reviewer visual olha uma amostra e não confere palavras.
      const geradosDaCopia = batchSkeleton;
      const textoSemCopiaPorSlide = designerBrainOn && !geradosDaCopia.some((item) => item.copy?.trim());
      let textIssuesLeft: TextIssue[] = [];
      let textSlidesFixed = 0;
      // Edição de UM slide pelo artista: usada pela correção do texto aprovado e pela rodada de
      // correção depois do revisor.
      const corrigir = async (slide: { html: string; css?: string }, instruction: string): Promise<{ html: string; css?: string }> => {
        await checkCancelled();
        return editHtmlSlide(
          async (systemInstruction, userPrompt) => {
            const response = await generateWithRetry(getGeminiClient(), {
              model: preferredModel,
              contents: userPrompt,
              config: {
                systemInstruction,
                responseMimeType: 'application/json',
                maxOutputTokens: 16384,
                ...(config.geminiThinkingBudget >= 0 ? { thinkingConfig: { thinkingBudget: config.geminiThinkingBudget } } : {}),
              },
            }, preferredModel);
            return response.text ?? '{}';
          },
          {
            slide,
            instruction,
            brand: {
              name: brand.name,
              colors: identity.colors,
              primaryFonts: identity.primaryFonts,
              ownFonts,
              guidelines: brand.guidelines ?? undefined,
              // Com o cérebro ligado as camadas já estão no contexto; ele é a memória do projeto.
              agentPrompt: brandContext,
            },
            width: design.width,
            height: design.height,
            isolate: true,
          },
          extractJsonObject,
        );
      };
      if (textoSemCopiaPorSlide) {
        // Sem a copy distribuída por slide (o planner falhou e caiu no esqueleto genérico) não
        // há como conferir slide a slide: pular com aviso é melhor que acusar o deck inteiro.
        logger.warn('Cérebro ligado, mas o roteiro não distribuiu a copy por slide: checagem de texto pulada', { brandSlug: brand.slug });
      } else if (designerBrainOn && !stop.interruption) {
        ws.progress(sessionId, 83, 'Conferindo o texto com o aprovado...');
        const resultado = await correctTextDivergences({
          approved: geradosDaCopia.map((item) => item.copy),
          slides: design.slides,
          editSlide: corrigir,
          indexOffset: params.resumeFromStyleProof ? 1 : 0,
        });
        design.slides = resultado.slides;
        textIssuesLeft = resultado.remaining;
        textSlidesFixed = resultado.corrected.length;
        logger.info('Conferência do texto aprovado', {
          brandSlug: brand.slug,
          rodadas: resultado.attempts,
          corrigidos: textSlidesFixed,
          restantes: textIssuesLeft.map((i) => i.slideIndex + 1),
        });
      }

      // Moldura padrão nos espaços de foto vazios: a mesma em todos os slides, desenhada pelo sistema.
      // Vale com a regra de foto real ligada (cérebro completo OU ativada no chat): sem isto o artista
      // desenhava um quadro diferente em cada slide, e a pessoa não reconhecia onde a foto entra.
      if (photoRuleOn) {
        design.slides = design.slides.map((slide) => ({ ...slide, html: normalizeEmptyPhotoSlots(slide.html) }));

        // Foto fornecida que o artista colocou no slide: enquadra pelo rosto/assunto em vez do centro.
        const permitidas = new Set([
          ...brand.assetUrls.map((a) => a.url),
          ...(params.attachmentImages ?? []).map((a) => a.url),
        ]);
        const enquadrado = await autoFrameSlidePhotos({
          slides: design.slides,
          fonts: design.fonts,
          fontFaces: ownFontFaces,
          width: design.width,
          height: design.height,
          allowedUrls: permitidas,
        });
        design.slides = enquadrado.slides;
        if (enquadrado.framed > 0) {
          logger.info('Fotos enquadradas pelo assunto', { brandSlug: brand.slug, fotos: enquadrado.framed });
        }
      }

      // Ao retomar após aprovação da Amostra de Estilo, preserva a capa aprovada na
      // posição 0 na frente dos novos slides (2..N) antes de persistir/revisar.
      if (params.resumeFromStyleProof) {
        const coverRow = await prisma.slide.findFirst({ where: { postId, position: 0 } }).catch(() => null);
        const cj = coverRow?.contentJson as Record<string, unknown> | null | undefined;
        const coverFromDb = cj && typeof cj.html === 'string' && cj.html.trim()
          ? ({ html: cj.html, css: typeof cj.css === 'string' ? cj.css : undefined } satisfies HtmlDesignSlide)
          : undefined;
        const sessionBeforeResume = await getSession(sessionId).catch(() => null);
        const sessionFirstPage = sessionBeforeResume?.currentDesign?.[0] as { slides?: HtmlDesignSlide[] } | undefined;
        const fallbackPage = currentPages[0] as { slides?: HtmlDesignSlide[] } | undefined;
        const coverSlide = coverFromDb ?? sessionFirstPage?.slides?.[0] ?? fallbackPage?.slides?.[0];
        if (coverSlide) {
          design.slides = [coverSlide, ...design.slides];
        }
      }

      // Envelope de conteúdo (preview no front + persistência). kind html-design.
      const content = {
        kind: 'html-design' as const,
        version: 1 as const,
        source: 'codegen' as const,
        postId,
        width: design.width,
        height: design.height,
        format: design.format,
        fonts: design.fonts,
        // Só as próprias que o deck realmente usa; os bytes ficam na biblioteca.
        fontFaces: fontRefs.filter((r) => design.fonts.some((f) => f.toLowerCase() === r.family.toLowerCase())),
        slides: design.slides,
        reasoning: design.reasoning,
      };

      // Persiste no Redis + broadcast WS (design:update). O frontend renderiza o
      // envelope html-design via HtmlSlideRenderer (preview da Fábrica).
      if (design.slides.length > 0) {
        currentPages = await executeTool('set_design', { pages: [content] }, sessionId, currentPages);
      }

      // ── 3. Reviewer (visão sobre render fiel em chromium) ─────────────────────
      await checkCancelled();
      // Parada pedida durante o último lote (ou já vista por um lote): o deck com o
      // que existe segue para o salvamento; o revisor não roda.
      if (!stop.interruption) await stopRequested('antes do revisor');
      if (stop.interruption) {
        stop.interruption.slidesKept = design.slides.length;
        stop.interruption.total = slideCount;
      } else {
        ws.progress(sessionId, 85, 'Revisando resultado...');

        await updateSession(sessionId, { phase: 'reviewing', workerStatus: 'running' });
        const reviewingSession = await getSession(sessionId);
        if (reviewingSession) {
          ws.sessionState(sessionId, {
            phase: reviewingSession.phase,
            messages: reviewingSession.messages,
            currentDesign: reviewingSession.currentDesign,
            workerStatus: reviewingSession.workerStatus,
            reviewMode: reviewingSession.reviewMode,
          });
        }

        // Ponto seguro de consumo, o segundo: antes do revisor. A orientação que
        // chegou durante o último lote entra aqui — o revisor julga o deck contra
        // o que o usuário pediu DEPOIS do briefing, não só contra o briefing.
        const reviewerAdvice = await consumePendingAdvice(sessionId, { stage: 'revisor', scope: postId });
        adviceInEffect.push(...reviewerAdvice.map((a) => a.text));
        const reviewerBrief = adviceInEffect.length > 0
          ? `${brief}\n\nOrientações do usuário dadas durante a geração (o deck deve refleti-las):\n${adviceLines(adviceInEffect).join('\n')}`
          : brief;

        // Reviewer do HTML: crítica sobre o render fiel (rasteriza em chromium e o
        // modelo multimodal vê a arte). Fail-safe: se o reviewer estourar, aprova
        // para não travar a entrega.
        try {
          reviewResult = await runHtmlReviewer(design, brandContext, reviewerBrief);
          // Fail-safe interno do revisor (nada renderizou ou o modelo falhou): aprovado sem ninguém ver.
          if (reviewResult.unavailable) reviewUnavailable = true;
        } catch (reviewErr) {
          logger.error('Reviewer HTML falhou; aprovando por segurança (fail-safe)', { error: (reviewErr as Error).message });
          reviewResult = { approved: true, score: 75, deviations: [], feedback: 'Revisão automática indisponível', correctionInstructions: undefined };
          reviewUnavailable = true;
        }

        // Rodada de correção: o revisor reprovou → os slides com problema grave voltam ao artista
        // uma vez, com a correção que ele mesmo escreveu, e o deck é revisado de novo vendo esses
        // slides. Uma rodada só; o que seguir reprovado vai para a pessoa como rascunho.
        if (config.reviewCorrectionRound && !reviewUnavailable && !reviewResult.approved && design.slides.length > 0) {
          ws.progress(sessionId, 87, 'Corrigindo o que a revisão apontou...');
          const textOffset = params.resumeFromStyleProof ? 1 : 0;
          const confereTexto = designerBrainOn && !textoSemCopiaPorSlide;
          const pesoTexto = (html: string, i: number): number => {
            const issue = checkApprovedText([geradosDaCopia[i - textOffset]?.copy], [html], i)[0];
            return issue ? (issue.missingCount ?? issue.missing.length) + (issue.extraCount ?? issue.extra.length) : 0;
          };
          const rodada = await runReviewCorrectionRound({
            slides: design.slides,
            review: reviewResult,
            editSlide: (slide, instruction, i) => corrigir(slide, withScreenBrief(instruction, brief, i + 1)),
            // A correção visual não pode estragar o texto aprovado que a conferência já acertou.
            acceptEdit: (antes, depois, i) =>
              !confereTexto || i < textOffset || pesoTexto(depois.html, i) <= pesoTexto(antes.html, i),
            reReview: async (slides, mustSee) => {
              await checkCancelled();
              ws.progress(sessionId, 89, 'Revisando de novo...');
              const segunda = await runHtmlReviewer({ ...design, slides }, brandContext, reviewerBrief, { mustSee });
              // Aprovação "por segurança" não vale como veredito da correção: ninguém viu os slides novos.
              if (segunda.unavailable) throw new Error('segunda revisão indisponível');
              return segunda;
            },
            isFatal: (err) => (err as Error)?.message === 'Generation cancelled by user',
          });
          if (rodada.corrected.length > 0) {
            design.slides = photoRuleOn
              ? rodada.slides.map((slide, i) => (rodada.corrected.includes(i) ? { ...slide, html: normalizeEmptyPhotoSlots(slide.html) } : slide))
              : rodada.slides;
            reviewResult = rodada.review;
            if (textIssuesLeft.length > 0 && confereTexto) {
              textIssuesLeft = checkApprovedText(
                geradosDaCopia.map((item) => item.copy),
                design.slides.slice(textOffset).map((slide) => slide.html),
                textOffset,
              );
            }
            currentPages = await executeTool('set_design', { pages: [{ ...content, slides: design.slides }] }, sessionId, currentPages);
            const lista = rodada.corrected.map((i) => i + 1).join(', ');
            const desfecho = rodada.reReviewFailed
              ? 'A segunda revisão não rodou, então a peça segue como reprovada.'
              : `Na segunda revisão a nota foi ${reviewResult.score}/100${reviewResult.approved ? ' e a peça foi aprovada.' : '.'}`;
            ws.token(
              sessionId,
              `\n\n*A revisão reprovou a primeira versão (nota ${rodada.firstScore}/100). Ajustei ${rodada.corrected.length > 1 ? 'os slides' : 'o slide'} ${lista} com base nela. ${desfecho}*\n`,
            );
          }
          if (rodada.reverted) {
            ws.token(
              sessionId,
              `\n\n*A revisão reprovou a primeira versão (nota ${rodada.firstScore}/100). Tentei ajustar ${rodada.attempted.length > 1 ? 'os slides' : 'o slide'} ${rodada.attempted.map((i) => i + 1).join(', ')}, mas a segunda revisão não melhorou, então mantive a primeira versão.*\n`,
            );
          }
          logger.info('Rodada de correção do revisor', {
            brandSlug: brand.slug,
            notaInicial: rodada.firstScore,
            // A primeira revisão some quando a segunda a substitui: fica aqui para comparar desvio a desvio.
            desviosIniciais: rodada.firstDeviations.map((d) => `${d.slideIndex + 1}:${d.severity}`),
            corrigidos: rodada.corrected.map((i) => i + 1),
            desfeita: rodada.reverted,
            notaFinal: reviewResult.score,
            aprovado: reviewResult.approved,
            segundaRevisaoFalhou: rodada.reReviewFailed,
          });
        }

        // Conferência medida: o revisor vê uma amostra e dá uma nota; isto mede TODOS os slides no
        // render (texto fora do slide, cortado, encostado, letra pequena). Não muda o veredito, para
        // um falso alarme não reprovar a peça: soma os pontos à análise e avisa a pessoa.
        try {
          const medidos = measuredToDeviations(await measureDeck(design));
          if (medidos.length > 0) {
            reviewResult = { ...reviewResult, deviations: [...(reviewResult.deviations ?? []), ...medidos] };
            if (reviewResult.approved) {
              const linhas = medidos.map((d) => `- Slide ${d.slideIndex + 1}: ${d.description}`).join('\n');
              ws.token(sessionId, `\n\n${measuredSummary(medidos)}\n${linhas}\n`);
            }
          }
        } catch (measureErr) {
          logger.warn('Conferência medida falhou; segue sem ela', { error: (measureErr as Error).message });
        }

        // O que o laço de correção não conseguiu resolver vira desvio do mesmo formato do reviewer:
        // aparece na análise do chat, deixa o deck como "precisa de revisão" e alimenta o ajuste
        // cirúrgico quando a pessoa recusa. Um veredito só: se o texto reprova, o "peça aprovada"
        // do revisor visual não vai junto (a mensagem se contradizia).
        if (textIssuesLeft.length > 0) {
          logger.warn('Texto dos slides difere do texto aprovado', {
            slides: textIssuesLeft.map((i) => i.slideIndex + 1),
            brandSlug: brand.slug,
          });
          const feedback = textSlidesFixed > 0
            ? `Corrigi o texto de ${textSlidesFixed} slide(s) sozinho, mas o de ${textIssuesLeft.length} slide(s) ainda não confere com o texto aprovado.`
            : `O texto de ${textIssuesLeft.length} slide(s) não confere com o texto aprovado.`;
          reviewResult = {
            ...reviewResult,
            approved: false,
            deviations: [...(reviewResult.deviations ?? []), ...textIssuesToDeviations(textIssuesLeft)],
            // O texto manda no veredito: só mantém a crítica visual se ela já apontava problemas.
            feedback: reviewResult.approved ? feedback : `${feedback} ${reviewResult.feedback ?? ''}`.trim(),
          };
        } else if (textSlidesFixed > 0) {
          reviewResult = {
            ...reviewResult,
            feedback: `Corrigi o texto de ${textSlidesFixed} slide(s) para ficar igual ao aprovado. ${reviewResult.feedback ?? ''}`.trim(),
          };
        }

        // Guarda o review na sessão MESMO quando aprovado: se o usuário recusar
        // (review:decline), o brain usa estas deviations para montar um [EDIT]
        // cirúrgico — sem isto a recusa só tinha o texto solto do chat e a única
        // saída era regenerar o deck inteiro. O brain limpa no approve/decline.
        await updateSession(sessionId, {
          pendingReview: {
            score: reviewResult.score,
            feedback: reviewResult.feedback,
            deviations: reviewResult.deviations ?? [],
          },
        });
      }

      // Sem auto-regeneração: se o revisor não aprovou, mantemos ESTE design e
      // mostramos a análise para o usuário decidir o próximo passo no chat. A peça é
      // salva como rascunho, com a reprovação na porta de final (ver o salvamento abaixo).
      if (reviewResult && !reviewResult.approved) {
        const deviationsText = (reviewResult.deviations ?? [])
          .map((d) => `- [${d.severity}] ${d.slideIndex >= 0 ? `Slide ${d.slideIndex + 1}` : 'Geral'}: ${d.description}${d.fix ? ` → ${d.fix}` : ''}`)
          .join('\n');
        ws.token(
          sessionId,
          `\n\n**Análise do revisor (score ${reviewResult.score}/100):** ${reviewResult.feedback}\n${deviationsText ? `\n${deviationsText}\n` : ''}\n*Salvei este design como rascunho. Aprove para marcá-lo como pronto, ou me diga o que ajustar ou se prefere que eu refaça do zero.*\n`,
        );
      }


      // Status por bloco (§4.1): o resultado diz o que ficou de fora da arte e se a peça pode ser final.
      if (designerBrainOn && copy?.hasMarkers && design.slides.length > 0) {
        const { guidance, withheld } = copy.excluded;
        const fora = [
          guidance > 0 ? `${guidance} bloco${guidance > 1 ? 's' : ''} de fala/contexto/apoio ${guidance > 1 ? 'serviram' : 'serviu'} só de orientação` : '',
          withheld > 0 ? `${withheld} bloco${withheld > 1 ? 's' : ''} interno${withheld > 1 ? 's' : ''}/não exibir ${withheld > 1 ? 'não foram enviados' : 'não foi enviado'} à IA` : '',
        ].filter(Boolean);
        const linhas = [
          fora.length > 0 ? `**Texto da peça:** ${fora.join('; ')} e não ${guidance + withheld > 1 ? 'aparecem' : 'aparece'} na arte.` : '',
          copy.hasInReview ? '**Texto em revisão:** há texto marcado como "em revisão" na peça. Ela está diagramada como rascunho e não deve ser tratada como final até a aprovação.' : '',
          ...copy.conflicts.map((c) => `**Conflito de versões:** ${formatTextConflict(c)}`),
        ].filter(Boolean);
        if (linhas.length > 0) ws.token(sessionId, `\n\n${linhas.join('\n\n')}\n`);
      }

      // Fonte oficial do projeto que o sistema não consegue carregar: o artista usou uma substituta.
      // Antes isso passava em silêncio; agora o resultado diz qual faltou e qual entrou no lugar.
      if (designerBrainOn && design.slides.length > 0) {
        const aviso = fontSubstitutionNotice({ official: officialFontsFor(brand.slug, savedProfile), used: design.fonts, installed: ownFonts });
        fontNoticeText = aviso;
        if (aviso) {
          logger.warn('Fonte oficial do projeto indisponível, usando substituta', { brandSlug: brand.slug, usadas: design.fonts });
          ws.token(sessionId, `

${aviso}
`);
        }
      }

      // Pendências objetivas (§13 passo 8): o que o cadastro não definiu ou não bateu, dito à pessoa.
      // A fonte e o texto em revisão já têm aviso próprio acima; aqui entram as demais.
      if (designerBrainOn && design.slides.length > 0) {
        const overflowSlides = extractOverflowSlides(reviewResult?.deviations);
        const gate = computeFinalGate({
          hasInReview: false,
          requestedCount,
          generatedCount: design.slides.length,
          brainPending,
          overflowSlides,
        });
        if (gate.notes.length > 0) {
          ws.token(sessionId, `\n\n**Pendências:**\n${gate.notes.map((n) => `- ${n}`).join('\n')}\n`);
        }
      }

    } catch (err) {
      const isCancellation = err instanceof Error && (
        err.message === 'Generation cancelled by user' ||
        err.name === 'GenerationAbortedError'
      );
      if (isCancellation) {
        logger.info('Geração interrompida pelo usuário durante o design/review', { sessionId, postId });
        await prisma.post.update({
          where: { id: postId },
          data: { status: 'FAILED' },
        }).catch(() => {});
        throw err;
      }

      logger.error('Erro na geração de design', {
        postId,
        slideCount,
        model: artistModelFor(params.artistChoice),
        error: (err as Error).message,
        stack: (err as Error).stack,
      });
      // Atualiza o status do post para FAILED no banco de dados
      await prisma.post.update({
        where: { id: postId },
        data: { status: 'FAILED' },
      }).catch(() => {});
      
      ws.error(sessionId, `Não consegui gerar o design agora. ${humanizeGeminiError(err)}`);
      throw err;
    }

  // Parou no primeiro limite de lote, antes de sair um slide sequer: não há o que
  // salvar. Mesmo desfecho da parada antes da geração.
  if (stop.interruption && stop.interruption.slidesKept === 0) {
    return finishInterruptedEarly();
  }

  // ── Salvar post no banco ────────────────────────────────────────────────────
  // Também é o caminho da interrupção COM slides: o que já foi gerado é persistido
  // como um deck de verdade. O syncPostSlides apaga as linhas-placeholder dos
  // slides que não chegaram a ser gerados, então o deck fica com N reais, sem buracos.
  try {
    // currentPages[0] é o envelope html-design; persistimos ele + histórico de chat.
    const envelope = (currentPages[0] ?? {}) as unknown as Record<string, unknown>;
    const defaultReelMotion = format === 'reel' && !envelope.motion
      ? {
          preset: 'kinetic',
          transition: 'deck-spring',
          speed: 'fast',
          slideDurationSec: 3.5,
          enableGestures: true,
          enableParallax: true,
          enableSvgDraw: true,
        }
      : undefined;
    const postContent = {
      ...envelope,
      ...(defaultReelMotion ? { motion: defaultReelMotion } : {}),
      sessionId,
      chatHistory: session.messages
        .filter((m) => m.role === 'user' || m.role === 'assistant' || m.role === 'system')
        .map((m) => ({
          role: m.role,
          content: m.content,
          timestamp: m.timestamp,
          attachments: m.attachments?.map((a) => ({
            name: a.name,
            mimeType: a.mimeType,
            ...(a.url ? { url: a.url } : {}),
            ...(a.textContent ? { textContent: a.textContent } : {}),
            ...(!a.url && !a.textContent && a.dataBase64 ? { dataBase64: a.dataBase64 } : {}),
          })),
        })),
    };

    // Remove o array pesado de slides do JSON do post para usar a tabela slides
    // (a tabela relacional é a fonte).
    const contentToSave: Record<string, unknown> = { ...postContent };
    delete contentToSave.slides;

    // Porta de "final" (§2, §4.1, §13): pendências objetivas e o que impede a entrega. É gravada pelo
    // servidor; publicar e exportar a conferem. As pendências do cérebro só valem para marcas com o
    // cérebro ligado; a reprovação do revisor vale para qualquer marca.
    const reviewRejected = reviewResult !== null && !reviewResult.approved;
    const reviewRejection = reviewRejected
      ? reviewRejectionBlock(reviewResult?.score, reviewResult?.deviations ?? [])
      : undefined;
    const generatedCount = Array.isArray(envelope.slides) ? envelope.slides.length : slideCount;
    if (designerBrainOn || reviewRejection || reviewUnavailable) {
      const gate = computeFinalGate(designerBrainOn
        ? {
            hasInReview: copy?.hasInReview ?? false,
            textConflicts: (copy?.conflicts ?? []).map(formatTextConflict),
            requestedCount,
            generatedCount,
            fontNotice: fontNoticeText,
            brainPending,
            overflowSlides: extractOverflowSlides(reviewResult?.deviations),
            reviewRejection,
            reviewUnavailable,
          }
        : { hasInReview: false, generatedCount, reviewRejection, reviewUnavailable });
      if (gate.blocking.length > 0 || gate.notes.length > 0) {
        contentToSave.finalGate = gate;
        if (currentPages[0] && typeof currentPages[0] === 'object') {
          (currentPages[0] as Record<string, unknown>).finalGate = gate;
        }
      }
    }

    // Quais assets da Biblioteca de Mídia entraram de fato no deck — pra mostrar
    // um card de transparência na tela ("usei estas imagens da sua marca").
    // Cobre tanto o que o artista escolheu sozinho da lista oferecida (assetUrls)
    // quanto o que o imageResolver já resolveu por slide.
    try {
      const finalSlides = Array.isArray(envelope.slides) ? (envelope.slides as HtmlDesignSlide[]) : [];
      const htmlBlob = buildSlidesHtmlBlob(finalSlides);
      const offeredUrls = (brand.assetUrls ?? []).map((a) => a.url);
      const detectedUrls = detectAssetUrlsInHtml(htmlBlob, offeredUrls);
      const usedAssetUrls = mergeUsedAssetUrls(detectedUrls, Array.from(resolvedImages.values()).map((v) => v.imageUrl));

      if (usedAssetUrls.length > 0) {
        const usedAssets = await prisma.asset.findMany({
          where: { brandId: { in: brand.libraryBrandIds }, url: { in: usedAssetUrls } },
          select: { id: true, url: true, name: true },
        });
        contentToSave.usedAssets = usedAssets;
      }
    } catch (err) {
      logger.warn('Falha ao detectar assets usados no deck (não bloqueia o save)', { postId, error: (err as Error).message });
    }

    await prisma.post.update({
      where: { id: postId },
      data: {
        // Reprovada pelo revisor não é "Pronto": fica rascunho até a pessoa aprovar (review:approve).
        status: reviewRejected ? 'DRAFT' : 'READY',
        content: contentToSave as Prisma.InputJsonValue,
      },
    });

    // Sincroniza os slides gerados com a tabela slides relacional
    await syncPostSlides(postId, postContent);

    // Atualiza memória de longo prazo da marca
    const mem = await getBrandMemory(session.brandSlug);
    await updateBrandMemory(session.brandSlug, {
      pastPresentations: [
        ...mem.pastPresentations,
        { id: postId, title: brief.slice(0, 60), templateIds: [], createdAt: Date.now() },
      ].slice(-20),
    });
    // Captura os slides gerados como assets da marca (fila própria, best-effort
    // — não atrasa nem arrisca a resposta que o usuário já está vendo na tela).
    // Import dinâmico: queue.ts importa este módulo para o worker do pipeline,
    // um import estático aqui criaria ciclo.
    import('../infra/queue.js')
      .then((m) => m.enqueueAssetCapture({ postId }))
      .catch((err) => logger.error('Falha ao enfileirar captura de assets', { postId, error: (err as Error).message }));
  } catch (err) {
    logger.error('Falha ao salvar o post', { error: (err as Error).message });
  }

  // ── Finalizar ──────────────────────────────────────────────────────────────
  // Interrompido com slides salvos: NÃO é `done` (sem "o que achou do resultado?",
  // sem notificação de conclusão, sem revisão) nem Amostra de Estilo. A sessão volta a
  // ouvir e o cliente é avisado de onde parou; a mensagem do usuário, que motivou a
  // parada, é o próximo turno.
  if (stop.interruption) {
    await announceInterruption(stop.interruption);
    return { interrupted: stop.interruption };
  }

  if (params.generateStyleProofOnly) {
    await updateSession(sessionId, { 
      phase: 'listening', // Volta para listening para aprovar a amostra
      workerStatus: 'idle',
      pendingStyleProof: {
        format,
        aspectRatio: params.aspectRatio,
        postId,
        skeleton,
        brief,
        sourceCopy,
      },
      activeQuestion: {
        id: randomUUID(),
        kind: 'generic',
        question: 'Gerei o primeiro slide como amostra visual. O estilo agradou? Posso seguir por essa linha?',
        options: [
          { id: 'aprovado', label: 'Aprovado', description: 'Gerar o restante da apresentação' },
          { id: 'reprovado', label: 'Quero mudar algo', description: 'Ajustar o estilo primeiro' }
        ],
        allowFreeform: true,
        allowSkip: false,
        mode: session.reviewMode,
        source: 'system',
      }
    });
  } else {
    await updateSession(sessionId, { 
      phase: 'done', 
      workerStatus: 'done',
      currentDesign: currentPages,
      // Peça pronta NÃO deixa pergunta ativa. Aqui era gravado um "O que achou do
      // resultado?" que o `session:state` logo abaixo não levava: o cartão não aparecia
      // ao terminar a geração e ficava guardado na sessão, para brotar na thread no
      // primeiro `session:state` que o carregasse — toda reconexão automática de socket
      // (troca de aba, oscilação de rede), em toda geração. Era uma das origens do
      // "pop-up que volta". A decisão sobre o resultado já tem lugar próprio: o aviso
      // "Pronto"/"Revisar" (NotificationCard, com Aprovar e Refazer) e o próprio chat.
      // Regra 1 de docs/features/06_modo_guiado_pergunta_ativa.md.
      activeQuestion: null,
    });
  }
  const finalSession = await getSession(sessionId);
  if (finalSession) {
    ws.sessionState(sessionId, {
      phase: finalSession.phase,
      messages: finalSession.messages,
      currentDesign: finalSession.currentDesign,
      workerStatus: finalSession.workerStatus,
      reviewMode: finalSession.reviewMode,
      // O estado que a tela recebe é o estado que o servidor tem. Sem este campo a
      // pergunta da Amostra de Estilo (acima) ficava só no Redis e só aparecia numa
      // reconexão — a mesma omissão já corrigida no bundle de imagens, mais acima.
      activeQuestion: finalSession.activeQuestion ?? null,
    });
  }

  if (postId) ws.done(sessionId, postId);

  ws.notify(sessionId, {
    kind: reviewResult?.approved ? 'done' : 'needs_review',
    message: reviewResult?.feedback ?? 'Design gerado com sucesso!',
    sessionId,
  });
}
