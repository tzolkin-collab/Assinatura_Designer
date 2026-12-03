import { Router, Response, NextFunction } from 'express';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import type { Prisma } from '@prisma/client';
import prisma from '../infra/prisma.js';
import { createError } from '../middleware/errorHandler.js';
import { AuthRequest } from '../middleware/auth.js';
import { brandMemberFilter, ANY_MEMBER, EDITORS, FORBIDDEN_MESSAGE } from '../middleware/brandAccess.js';
import { estimatePostCost, isPostInProgress } from '../ai/generationCost.js';
import { renderHtmlToPng } from '../export/htmlRaster.js';
import { buildSlideDocument, editHtmlSlide } from '../design/htmlDesign.js';
import { getGeminiClient } from '../ai/geminiClient.js';
import { config } from '../config.js';
import { generateWithRetry } from '../ai/geminiRetry.js';
import { extractJsonObject } from '../infra/jsonHelper.js';
import { resolveBrandContext } from '../brand/brandContext.js';
import { mergeSlidesIntoPost, syncPostSlides } from '../design/postHelper.js';
import { snapshotPost, restorePostVersion } from '../design/postVersions.js';
import { applySlideCode } from '../design/slideEdit.js';
import { MAX_DECK_SLIDES, applySlideStructure, slideStructureSchema } from '../design/slideStructure.js';
import { applySlideText, slideTextSchema } from '../design/slideText.js';
import { checkLiveSelectors, liveSlideSchema, sanitizeLiveCss, type LiveDeck } from '../design/liveDeck.js';
import { resolveSlideEditBrand } from '../design/slideEditContext.js';
import type { DesignFormat } from '../design/canvasSize.js';
import { applySlidePhoto } from '../design/slidePhoto.js';
import { CanvaNotConnectedError, readCanvaExportStatus, readDeckExportStatus, requestCanvaExport, requestDeckExport, type ExportablePost } from '../export/exportJobs.js';
import { withServerOwnedMcp } from '../design/mcpOwnership.js';
import { withServerOwnedFinalGate } from '../designerBrain/finalGate.js';
import { assertDeliverableContent } from '../design/finalGateGuard.js';
import type { HtmlSlideContent } from '../design/types.js';
import { listPhotoSlots } from '../design/photoSlot.js';
import { enrichAiContext } from '../ai/aiContext.js';
import { deckExportQueue } from '../infra/queue.js';
import { publishPost, unpublishPost, type HostingConfig } from '../export/presentationHosting.js';
import { setChatEnabled } from '../export/presentationChat.js';
import { z } from 'zod';
import { parseBody } from '../infra/validate.js';

const exportFileSchema = z.object({
  format: z.enum(['pdf', 'zip', 'pptx', 'html', 'mp4'], {
    errorMap: () => ({ message: "format deve ser 'pdf', 'zip', 'pptx', 'html' ou 'mp4'" }),
  }),
  confirmarRascunho: z.boolean().optional(),
});
const createVersionSchema = z.object({ label: z.string().optional() });
const duplicateSchema = z.object({ name: z.string().trim().min(1).max(255).optional() });
const exportCanvaSchema = z.object({
  slideIndex: z.number().int().nonnegative().optional(),
  mode: z.enum(['png', 'pptx']).optional(),
  confirmarRascunho: z.boolean().optional(),
});
const publishSchema = z.object({
  confirmarRascunho: z.boolean().optional(),
  hostingConfig: z.object({
    autoplay: z.boolean().optional(),
    showCounter: z.boolean().optional(),
    motion: z.object({
      preset: z.enum(['none', 'editorial', 'kinetic', 'spring-fluid', 'minimal', 'cinematic']).optional(),
      transition: z.enum(['none', 'fade', 'slide', 'zoom', 'wipe', 'deck-spring']).optional(),
      speed: z.enum(['slow', 'normal', 'fast']).optional(),
      slideDurationSec: z.number().min(1).max(30).optional(),
      enableGestures: z.boolean().optional(),
      enableParallax: z.boolean().optional(),
      enableSvgDraw: z.boolean().optional(),
    }).optional(),
  }).optional().default({}),
});
const chatToggleSchema = z.object({ enabled: z.boolean() });
import { resolveRenderableDeckWithFonts } from '../design/renderableDeck.js';

export const postsRouter = Router();

/** Porta de "final": peça com texto em revisão só sai como entrega se a pessoa confirmar que é rascunho. */
function assertDeliverable(content: unknown, action: string, confirmarRascunho?: boolean): void {
  assertDeliverableContent(content, action, confirmarRascunho, (msg) =>
    createError(409, msg, 'DRAFT_NOT_FINAL'),
  );
}

// POST /api/posts/:id/edit-slide - edição cirúrgica de um slide html-design via instrução
postsRouter.post('/:id/edit-slide', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { slideIndex, instruction, isolate, target, previousInstructions } = (req.body ?? {}) as {
      slideIndex?: number;
      instruction?: string;
      isolate?: boolean;
      /** Instruções já aplicadas a este slide, para o modelo resolver referências
       *  como "de novo" ou "um pouco menos". Vem do cliente porque é ele quem
       *  sabe o que ESTE usuário pediu nesta sessão de edição. */
      previousInstructions?: unknown;
      /** Elemento clicado no preview (seletor "inspecionar" do editor). */
      target?: { identifier?: string; path?: string; text?: string; outerHTML?: string };
    };
    if (typeof instruction !== 'string' || !instruction.trim()) throw createError(400, 'instruction é obrigatória');

    // Só strings, truncadas: o target vai para um prompt, não para o banco.
    const targetElement = target && typeof target === 'object'
      ? {
          identifier: typeof target.identifier === 'string' ? target.identifier.slice(0, 200) : undefined,
          path: typeof target.path === 'string' ? target.path.slice(0, 400) : undefined,
          text: typeof target.text === 'string' ? target.text.slice(0, 200) : undefined,
          outerHTML: typeof target.outerHTML === 'string' ? target.outerHTML.slice(0, 1000) : undefined,
        }
      : undefined;

    // Mesmo tratamento do target: vira prompt, não vai para o banco. Teto de 6 e
    // 300 chars cada — o suficiente para dar referência sem inchar o contexto.
    const historicoInstrucoes = Array.isArray(previousInstructions)
      ? previousInstructions
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(-6)
          .map((t) => t.trim().slice(0, 300))
      : undefined;

    const post = await prisma.post.findFirst({
      where: { id, brand: brandMemberFilter(req.user?.userId, EDITORS) },
      include: { brand: true, slides: { orderBy: { position: 'asc' } } },
    });
    if (!post) throw createError(404, 'Post not found');

    const postWithSlides = mergeSlidesIntoPost(post);
    const content = postWithSlides.content as unknown as HtmlSlideContent;
    if (!content || content.kind !== 'html-design' || !Array.isArray(content.slides) || content.slides.length === 0) {
      throw createError(400, 'Edição disponível apenas para posts html-design');
    }

    const idx = Math.max(0, Math.min(Number(slideIndex) || 0, content.slides.length - 1));

    // A rota não passa por requireBrandRole (a marca vem pelo post): sem isto o
    // gasto desta edição não cairia no teto diário da marca.
    enrichAiContext({ brandSlug: post.brand.slug, postId: post.id, feature: 'edit-slide' });

    // O estado de antes da IA vira versão. É o único jeito de o usuário voltar:
    // a edição escreve direto na tabela de slides.
    await snapshotPost(post.id, {
      source: 'AI',
      label: `Antes da IA editar o slide ${idx + 1}: "${instruction.trim().slice(0, 100)}"`,
      userId: req.user?.userId,
    });

    const brand = await resolveBrandContext(post.brand.slug);
    const model = config.models.artist;
    // As mesmas regras da geração (Cérebro em camadas, fontes próprias), não só o cadastro antigo.
    // O Cérebro só distingue apresentação de imagem avulsa (carrossel, story e reel são lâminas avulsas).
    // O e-book A4 tem o mesmo tipo de apresentação no banco; o que o distingue é o formato do conteúdo.
    const formato: DesignFormat = (content as { format?: unknown }).format === 'ebook'
      ? 'ebook'
      : String(post.type).toUpperCase() === 'PRESENTATION' ? 'presentation' : 'single';
    const regras = await resolveSlideEditBrand(brand, formato);

    const edited = await editHtmlSlide(
      async (si, up) =>
        (await generateWithRetry(getGeminiClient(), {
          model,
          contents: up,
          config: {
            systemInstruction: si,
            responseMimeType: 'application/json',
            maxOutputTokens: 32768,
            // Sem o teto, o raciocínio comia a saída e o JSON vinha cortado (o mesmo da geração).
            ...(config.geminiThinkingBudget >= 0 ? { thinkingConfig: { thinkingBudget: config.geminiThinkingBudget } } : {}),
          },
        }, model)).text ?? '{}',
      {
        slide: content.slides[idx],
        instruction,
        previousInstructions: historicoInstrucoes,
        brand: {
          name: brand.name,
          colors: brand.colors,
          primaryFonts: brand.primaryFonts,
          ownFonts: regras.ownFonts,
          guidelines: regras.guidelines,
          agentPrompt: regras.agentPrompt,
        },
        width: content.width ?? 1080,
        height: content.height ?? 1080,
        isolate: isolate !== false,
        targetElement,
      },
      extractJsonObject,
    );

    // Atualiza individualmente o registro do slide no banco
    const existingSlide = post.slides.find((s) => s.position === idx);
    if (existingSlide) {
      await prisma.slide.update({
        where: { id: existingSlide.id },
        data: {
          contentJson: edited as unknown as Prisma.InputJsonValue,
          htmlRender: buildSlideDocument(edited, content.fonts ?? ['Inter'], content.width ?? 1080, content.height ?? 1080),
        },
      });
    }

    // Toca o updatedAt do Post
    await prisma.post.update({
      where: { id: post.id },
      data: { updatedAt: new Date() },
    });

    res.json({ data: { slideIndex: idx, slide: edited } });
  } catch (error) {
    next(error);
  }
});

// PUT /api/posts/:id/slides/:index/code — A PRIMITIVA de edição do produto.
//
// O slide É um arquivo html/css. Este endpoint é a única porta de escrita desse
// arquivo, e TODOS os caminhos convergem nele conceitualmente: o humano editando
// o código na aba Fonte, a IA via editHtmlSlide (edit-slide/chat) e qualquer
// automação futura. O código chega CRU e sai SANITIZADO aqui (mesmo DOMPurify
// da geração — o que passar disto executa no chromium do raster), com versão
// snapshotada antes: errou, restaura.
postsRouter.put('/:id/slides/:index/code', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const idx = Math.max(0, parseInt(req.params.index as string, 10) || 0);
    const { html, css } = (req.body ?? {}) as { html?: string; css?: string };
    if (typeof html !== 'string' || !html.trim()) throw createError(400, 'html é obrigatório');

    // Autorização aqui; a escrita (sanitiza + snapshot + grava) é de design/slideEdit.ts, a mesma do MCP.
    await findPostForUser(id, req.user?.userId, EDITORS);

    const { slideIndex, slide } = await applySlideCode({
      postId: id,
      index: idx,
      html,
      css,
      userId: req.user?.userId,
      source: 'EDITOR',
    });

    res.json({ data: { slideIndex, slide } });
  } catch (error) {
    next(error);
  }
});

// Texto editado direto no palco (dois cliques no texto do slide), sem IA. O navegador manda onde
// estava o elemento e o miolo novo; o servidor troca só isso no HTML gravado e sanitiza.
postsRouter.put('/:id/slides/:index/text', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const idx = Math.max(0, parseInt(req.params.index as string, 10) || 0);
    const edit = parseBody(slideTextSchema, req.body ?? {});
    await findPostForUser(id, req.user?.userId, EDITORS);
    const { slideIndex, slide } = await applySlideText({ postId: id, index: idx, edit, userId: req.user?.userId });
    res.json({ data: { slideIndex, slide } });
  } catch (error) {
    next(error);
  }
});

// ── Estrutura do deck ────────────────────────────────────────────────────────
// Duplicar, excluir, mover e reinserir um slide, sem IA. A ordem nova é montada no servidor a
// partir do que já está gravado; o roteiro ao vivo e os ajustes de animação por slide andam junto.
postsRouter.post('/:id/slides/structure', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const op = parseBody(slideStructureSchema, req.body ?? {});
    await findPostForUser(id, req.user?.userId, EDITORS);
    const result = await applySlideStructure({ postId: id, op, userId: req.user?.userId });
    res.json({ data: result });
  } catch (error) {
    next(error);
  }
});

// ── Roteiro ao vivo ──────────────────────────────────────────────────────────
// O roteiro de movimento (content.live) só entrava pelo agente (set_live_motion). Esta rota deixa
// a pessoa ajustar no editor o que o palco toca: mesma validação, mesma limpeza de CSS.
const liveBodySchema = z.object({ slides: z.array(liveSlideSchema).max(MAX_DECK_SLIDES) });

postsRouter.put('/:id/live', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { slides } = parseBody(liveBodySchema, req.body ?? {});
    await findPostForUser(id, req.user?.userId, EDITORS);

    const post = await prisma.post.findFirst({
      where: { id },
      select: { id: true, content: true, slides: { orderBy: { position: 'asc' }, select: { contentJson: true } } },
    });
    if (!post) throw createError(404, 'Post not found');
    const slidesHtml = post.slides.map((s) => {
      const cj = (s.contentJson ?? {}) as { html?: unknown };
      return typeof cj.html === 'string' ? cj.html : '';
    });
    if (slidesHtml.length === 0) throw createError(400, 'Esta peça não tem slides em HTML.');
    if (slides.length > slidesHtml.length) throw createError(400, 'O roteiro tem mais slides que a peça.');

    const live: LiveDeck = {
      version: 1,
      slides: Array.from({ length: slidesHtml.length }, (_, i) => {
        const s = slides[i] ?? {};
        return s.css ? { ...s, css: sanitizeLiveCss(s.css) } : s;
      }),
    };
    const hasMotion = live.slides.some((s) => s.enter?.length || s.builds?.length || s.in);
    const base = (post.content && typeof post.content === 'object' && !Array.isArray(post.content) ? post.content : {}) as Record<string, unknown>;
    const { live: _old, ...rest } = base;

    await snapshotPost(post.id, { source: 'EDITOR', userId: req.user?.userId, label: 'Antes de ajustar o roteiro de movimento' });
    await prisma.post.update({
      where: { id: post.id },
      // Sem movimento em nenhum slide o roteiro sai: a peça volta ao player comum.
      data: { content: (hasMotion ? { ...rest, live } : rest) as unknown as Prisma.InputJsonValue },
    });

    res.json({ data: { live: hasMotion ? live : null, issues: hasMotion ? checkLiveSelectors(live, slidesHtml) : [] } });
  } catch (error) {
    next(error);
  }
});

// ── Espaço de foto ─────────────────────────────────────────────────────────────
// O artista reserva a área da foto como <div data-photo-slot="N"> (ver lib/photoSlot.ts).
// Estas duas rotas são o que deixa a pessoa colocar, trocar e enquadrar a foto depois,
// sem refazer a arte e sem a IA no meio: nenhuma chamada de modelo, nenhuma geração.

const photoSlotSchema = z.object({
  slot: z.string().min(1).max(40),
  // string = coloca/troca; null = esvazia o espaço; ausente = só muda o enquadramento da foto atual.
  assetUrl: z.string().url().max(2048).nullable().optional(),
  position: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
  fit: z.enum(['cover', 'contain']).optional(),
  // Enquadrar pelo assunto a foto que já está no espaço. Usa a IA nativa: só roda com a ativação.
  autoFrame: z.boolean().optional(),
});

postsRouter.get('/:id/slides/:index/photo-slots', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const idx = Math.max(0, parseInt(req.params.index as string, 10) || 0);
    const post = await prisma.post.findFirst({
      where: { id, brand: brandMemberFilter(req.user?.userId, ANY_MEMBER) },
      include: { slides: { orderBy: { position: 'asc' } } },
    });
    if (!post) throw createError(404, 'Post não encontrado');

    const content = mergeSlidesIntoPost(post).content as unknown as HtmlSlideContent;
    const slide = content?.kind === 'html-design' ? content.slides?.[idx] : undefined;
    if (!slide) throw createError(404, 'Slide não encontrado');

    res.json({ data: { slideIndex: idx, slots: listPhotoSlots(slide.html) } });
  } catch (error) {
    next(error);
  }
});

postsRouter.put('/:id/slides/:index/photo', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const idx = Math.max(0, parseInt(req.params.index as string, 10) || 0);
    const body = parseBody(photoSlotSchema, req.body ?? {});

    // Autorização aqui; a troca da foto (biblioteca da marca, enquadramento, sanitização, snapshot) é de
    // design/slidePhoto.ts, a mesma do MCP.
    await findPostForUser(id, req.user?.userId, EDITORS);

    const applied = await applySlidePhoto({
      postId: id,
      index: idx,
      slot: body.slot,
      assetUrl: body.assetUrl,
      position: body.position,
      fit: body.fit,
      autoFrame: body.autoFrame,
      userId: req.user?.userId,
      source: 'EDITOR',
    });

    res.json({ data: { slideIndex: applied.slideIndex, slide: applied.slide, slots: applied.slots, framing: applied.framing } });
  } catch (error) {
    next(error);
  }
});

// GET /api/posts/:id/export?slide=N&format=png|html - baixa UM slide.
//
// `html` é o "ver a fonte" do slide: o mesmo documento que vai para o chromium,
// devolvido como arquivo. Custa uma compilação e nenhum render — dá para baixar
// no meio de uma geração, porque os slides já estão na tabela relacional e o
// `mergeSlidesIntoPost` remonta o IR a partir dela.
postsRouter.get('/:id/export', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const post = await prisma.post.findFirst({
      where: { id, brand: brandMemberFilter(req.user?.userId, ANY_MEMBER) },
      include: { slides: { orderBy: { position: 'asc' } } },
    });
    if (!post) throw createError(404, 'Post not found');

    const postWithSlides = mergeSlidesIntoPost(post);
    const deck = await resolveRenderableDeckWithFonts(postWithSlides.content);
    if (!deck) {
      throw createError(400, 'Export disponível apenas para designs html-design');
    }

    const requested = Number(req.query.slide ?? 0) || 0;
    const slideIdx = Math.max(0, Math.min(requested, deck.count - 1));

    const doc = deck.docAt(slideIdx);
    const nomeBase = `post-${id.slice(0, 8)}-slide-${slideIdx + 1}`;

    if (req.query.format === 'html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${nomeBase}.html"`);
      res.send(doc);
      return;
    }

    const png = await renderHtmlToPng(doc, { width: deck.width, height: deck.height, maxDim: 0 }); // full-res

    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="${nomeBase}.png"`);
    res.send(png);
  } catch (error) {
    next(error);
  }
});

// GET /api/posts/:id - Get single post with its content
postsRouter.get('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const post = await prisma.post.findFirst({
      where: {
        id,
        brand: brandMemberFilter(req.user?.userId, ANY_MEMBER)
      },
      include: {
        brand: true,
        slides: { orderBy: { position: 'asc' } }
      }
    });

    if (!post) throw createError(404, 'Post not found');
    res.json({ data: mergeSlidesIntoPost(post) });
  } catch (error) {
    next(error);
  }
});

// GET /api/posts/:id/cost - custo ESTIMADO do deck, somando o rastro de todos os runs dele.
//
// Diferente das rotas vizinhas, quem não é membro da marca do post recebe 403 (e não 404):
// a tela do editor precisa distinguir "sem permissão" de "deck inexistente". O id do post
// é um UUID, então confirmar que ele existe não entrega nada de útil a quem não é da marca.
postsRouter.get('/:id/cost', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const userId = req.user?.userId;
    if (!userId) throw createError(401, 'Unauthorized');

    const post = await prisma.post.findUnique({ where: { id }, select: { id: true, brandId: true } });
    if (!post) throw createError(404, 'Post not found');

    const membership = await prisma.brandMember.findUnique({
      where: { userId_brandId: { userId, brandId: post.brandId } },
      select: { role: true },
    });
    if (!membership || !ANY_MEMBER.includes(membership.role)) throw createError(403, FORBIDDEN_MESSAGE);

    // Só o que a conta usa: o promptText/responseText dos steps são MBs e não custam nada aqui.
    const runs = await prisma.generationRun.findMany({
      where: { postId: id },
      orderBy: { startedAt: 'asc' },
      select: {
        status: true,
        feature: true,
        startedAt: true,
        finishedAt: true,
        steps: {
          orderBy: { seq: 'asc' },
          select: { kind: true, role: true, model: true, inputTokens: true, outputTokens: true, error: true, metadata: true },
        },
      },
    });

    // Deck anterior ao rastreamento (ou cujo run nunca abriu): não é erro, é ausência de dado.
    if (runs.length === 0) {
      res.json({
        data: {
          available: false,
          reason: 'Este deck foi gerado antes do rastreamento de custo, então não há chamadas registradas para estimar.',
        },
      });
      return;
    }

    const estimate = estimatePostCost(runs.map((r) => ({ run: r, steps: r.steps })));
    if (estimate.calls === 0 && estimate.unmeteredSteps === 0) {
      res.json({ data: { available: false, reason: 'Ainda não há chamadas de IA registradas para este deck.' } });
      return;
    }

    res.json({
      data: {
        available: true,
        runs: runs.length,
        // Geração ainda em curso: o valor sobe até o run fechar. Só conta run
        // 'pipeline' RUNNING e recente — ver isPostInProgress (generationCost.ts)
        // para o motivo: run implícito de edit-slide/chat nunca fecha sozinho e
        // não pode travar isto em "em andamento" para sempre.
        inProgress: isPostInProgress(runs),
        ...estimate,
      },
    });
  } catch (error) {
    next(error);
  }
});

// PUT /api/posts/:id - Update post content
postsRouter.put('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { status, folderId, name } = req.body;
    let { content } = req.body;

    const post = await prisma.post.findFirst({
      where: {
        id,
        brand: brandMemberFilter(req.user?.userId, EDITORS)
      },
      select: { id: true, brandId: true, content: true }
    });

    if (!post) throw createError(404, 'Post not found');

    // A procedência de peça de agente (content.mcp) é do servidor: o corpo nunca a altera.
    if (content !== undefined) content = withServerOwnedFinalGate(withServerOwnedMcp(content, post.content), post.content);

    const dataToUpdate: Prisma.PostUncheckedUpdateInput = {};
    if (name !== undefined) {
      dataToUpdate.name = name;
    }

    if (content !== undefined) {
      // Congela o estado anterior ANTES de sobrescrever. Debounce e dedupe ficam
      // no snapshotPost: o editor salva direto e não pode virar uma versão por tecla.
      await snapshotPost(post.id, { source: 'EDITOR', userId: req.user?.userId });

      if (content && content.kind === 'html-design' && Array.isArray(content.slides)) {
        // Sincroniza os slides relacionais primeiro
        await syncPostSlides(post.id, content);

        // Remove os slides do blob de conteúdo do post para economizar espaço
        const contentToSave = { ...content };
        delete contentToSave.slides;
        dataToUpdate.content = contentToSave as Prisma.InputJsonValue;
      } else if (content && content.kind === 'ir-design' && content.ir && Array.isArray(content.ir.slides)) {
        // ir-design guarda os slides na tabela relacional. Sem este sync, o
        // mergeSlidesIntoPost sobrescreve as edições com os slides antigos no
        // próximo load — as edições do editor IR seriam perdidas.
        await syncPostSlides(post.id, content);

        // Tira os slides do blob (a tabela relacional é a fonte de verdade; o
        // merge re-hidrata ir.slides na leitura).
        const contentToSave = { ...content, ir: { ...content.ir } };
        delete contentToSave.ir.slides;
        dataToUpdate.content = contentToSave as Prisma.InputJsonValue;
      } else {
        dataToUpdate.content = content as Prisma.InputJsonValue;
      }
    }

    const statusValue =
      status === 'DRAFT' || status === 'GENERATING' || status === 'READY' || status === 'FAILED'
        ? status
        : undefined;
    if (statusValue) {
      dataToUpdate.status = statusValue;
    }

    if (folderId !== undefined) {
      if (folderId === null) {
        dataToUpdate.folderId = null;
      }
      
      if (folderId !== null && typeof folderId === 'string') {
        const folder = await prisma.folder.findFirst({
          where: {
            id: folderId,
            brandId: post.brandId,
            brand: brandMemberFilter(req.user?.userId, EDITORS)
          },
          select: { id: true }
        });

        if (!folder) throw createError(404, 'Folder not found');
        dataToUpdate.folderId = folderId;
      }
      
      if (folderId !== null && typeof folderId !== 'string') {
        throw createError(400, 'Invalid folderId');
      }
    }

    const updatedPost = await prisma.post.update({
      where: { id: post.id },
      data: dataToUpdate,
      include: { brand: true, slides: { orderBy: { position: 'asc' } } }
    });

    res.json({ data: mergeSlidesIntoPost(updatedPost) });
  } catch (error) {
    next(error);
  }
});

/** Acha o post e checa a marca do usuário. `roles` decide se é leitura ou escrita. */
async function findPostForUser(postId: string, userId: string | undefined, roles = EDITORS) {
  const post = await prisma.post.findFirst({
    where: { id: postId, brand: brandMemberFilter(userId, roles) },
    select: { id: true },
  });
  if (!post) throw createError(404, 'Post not found');
  return post;
}

// GET /api/posts/:id/versions - histórico do post (sem o conteúdo: são MBs por versão)
postsRouter.get('/:id/versions', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    await findPostForUser(id, req.user?.userId, ANY_MEMBER);

    const versions = await prisma.postVersion.findMany({
      where: { postId: id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        label: true,
        source: true,
        slideCount: true,
        createdAt: true,
        createdBy: { select: { id: true, name: true } },
      },
    });

    res.json({ data: versions });
  } catch (error) {
    next(error);
  }
});

// POST /api/posts/:id/versions - marca uma versão à mão ("salvar como ponto de retorno")
postsRouter.post('/:id/versions', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { label } = parseBody(createVersionSchema, req.body ?? {});
    await findPostForUser(id, req.user?.userId);

    const version = await snapshotPost(id, {
      source: 'MANUAL',
      label: label?.trim() || undefined,
      userId: req.user?.userId,
    });

    // `null` = o conteúdo é idêntico à última versão. Não é erro: já está guardado.
    if (!version) {
      return res.status(200).json({ data: null, message: 'Nada mudou desde a última versão.' });
    }

    res.status(201).json({ data: version });
  } catch (error) {
    next(error);
  }
});

// POST /api/posts/:id/duplicate - cria uma peça nova com o mesmo conteúdo e os mesmos slides.
//
// A cópia nasce despublicada e sem vínculo com o Canva. Não leva `content.mcp`: o agente que
// criou a original não vira dono da cópia. Leva `content.finalGate`: a trava de rascunho vale
// para o mesmo texto, e copiar não pode ser um jeito de escapar dela.
postsRouter.post('/:id/duplicate', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { name } = parseBody(duplicateSchema, req.body ?? {});

    const post = await prisma.post.findFirst({
      where: { id, brand: brandMemberFilter(req.user?.userId, EDITORS) },
      include: { slides: { orderBy: { position: 'asc' } } },
    });
    if (!post) throw createError(404, 'Post not found');
    if (post.status === 'GENERATING') throw createError(409, 'A peça ainda está sendo gerada. Espere terminar para duplicar.');

    let content = post.content;
    if (content && typeof content === 'object' && !Array.isArray(content)) {
      const { mcp: _mcp, ...rest } = content as Record<string, unknown>;
      content = rest as Prisma.JsonObject;
    }

    const copy = await prisma.post.create({
      data: {
        name: name ?? `${post.name?.trim() || 'Sem título'} (cópia)`.slice(0, 255),
        type: post.type,
        status: post.status,
        content: (content ?? undefined) as Prisma.InputJsonValue | undefined,
        previewUrl: post.previewUrl,
        brandId: post.brandId,
        folderId: post.folderId,
        createdById: req.user?.userId ?? null,
        hostingConfig: (post.hostingConfig ?? undefined) as Prisma.InputJsonValue | undefined,
        slides: {
          create: post.slides.map((s) => ({
            contentJson: s.contentJson as Prisma.InputJsonValue,
            htmlRender: s.htmlRender,
            position: s.position,
            metadata: (s.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
          })),
        },
      },
      select: { id: true, name: true, brandId: true },
    });

    res.status(201).json({ data: copy });
  } catch (error) {
    next(error);
  }
});

// POST /api/posts/:id/versions/:versionId/restore - volta o post para a versão
postsRouter.post('/:id/versions/:versionId/restore', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const versionId = req.params.versionId as string;
    await findPostForUser(id, req.user?.userId);

    const post = await restorePostVersion(id, versionId, req.user?.userId);
    res.json({ data: post });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/posts/:id - Delete a post
postsRouter.delete('/:id', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const post = await findPostForUser(id, req.user?.userId, EDITORS);

    await prisma.post.delete({
      where: { id: post.id },
    });
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
});

// POST /api/posts/:id/publish — hospeda o post como apresentação pública
// navegável (Fase 5, Fatia 1). Gera/regenera o link público; republicar troca o
// slug (quem tinha o link antigo perde acesso — republicar não é "atualizar
// silenciosamente" o link já compartilhado).
postsRouter.post('/:id/publish', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { hostingConfig, confirmarRascunho } = parseBody(publishSchema, req.body ?? {});

    const post = await prisma.post.findFirst({
      where: { id, brand: brandMemberFilter(req.user?.userId, EDITORS) },
      select: { id: true, content: true },
    });
    if (!post) throw createError(404, 'Post não encontrado');
    assertDeliverable(post.content, 'publicar', confirmarRascunho);

    const { publicSlug, publishedAt } = await publishPost(post.id, hostingConfig as HostingConfig);
    res.json({ data: { publicSlug, publishedAt, path: `/apresentacao/${publicSlug}` } });
  } catch (error) {
    next(error);
  }
});

// POST /api/posts/:id/unpublish — derruba o link público (o post continua
// existindo normalmente no app, só para de ser acessível de fora).
postsRouter.post('/:id/unpublish', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const post = await findPostForUser(id, req.user?.userId, EDITORS);

    await unpublishPost(post.id);
    res.json({ data: { success: true } });
  } catch (error) {
    next(error);
  }
});

// POST /api/posts/:id/chat/toggle — liga/desliga a caixa de perguntas da
// plateia AO VIVO (não é config de publish-time: o palestrante pode ligar no
// meio da apresentação). Guardado por publicSlug (Redis, efêmero), não no Post.
postsRouter.post('/:id/chat/toggle', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { enabled } = parseBody(chatToggleSchema, req.body ?? {});

    const post = await prisma.post.findFirst({
      where: { id, brand: brandMemberFilter(req.user?.userId, EDITORS) },
      select: { publicSlug: true, publishedAt: true },
    });
    if (!post) throw createError(404, 'Post não encontrado');
    if (!post.publicSlug || !post.publishedAt) {
      throw createError(400, 'Publique a apresentação antes de habilitar perguntas.');
    }

    await setChatEnabled(post.publicSlug, enabled);
    res.json({ data: { enabled } });
  } catch (error) {
    next(error);
  }
});

// POST /api/posts/:id/export-file { format: 'pdf' | 'zip' } — ENFILEIRA o export do
// deck INTEIRO como arquivo e devolve o jobId. É o "baixar o arquivo" que faltava:
// até aqui o deck só saía daqui em pedaços (um PNG por request) ou rasterizado no
// Canva. O PDF sai com texto de verdade, não pixel.
postsRouter.post('/:id/export-file', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { format, confirmarRascunho } = parseBody(exportFileSchema, req.body ?? {});
    const userId = req.user?.userId;

    const post = await prisma.post.findFirst({
      where: { id, brand: brandMemberFilter(userId, ANY_MEMBER) },
      include: { slides: { orderBy: { position: 'asc' } } },
    });
    if (!post) throw createError(404, 'Post não encontrado');
    assertDeliverable(post.content, 'exportar', confirmarRascunho);

    // Validação barata + enfileiramento: lib/exportJobs.ts, a mesma do MCP.
    const { jobId, total } = await requestDeckExport(post as unknown as ExportablePost, userId!, format);

    res.status(202).json({ data: { jobId, total } });
  } catch (error) {
    next(error);
  }
});

// GET /api/posts/:id/export-file/:jobId — progresso do export do deck.
postsRouter.get('/:id/export-file/:jobId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const status = await readDeckExportStatus(req.params.jobId as string, req.user!.userId, req.params.id as string);
    res.json({ data: status });
  } catch (error) {
    next(error);
  }
});

// GET /api/posts/:id/export-file/:jobId/download — entrega o ARQUIVO do export.
//
// O front não pode baixar direto do R2: a URL é de outra origem, então o
// atributo `download` do <a> é ignorado pelo navegador e o clique não vira
// arquivo. Aqui o backend faz proxy do R2 com Content-Disposition: attachment
// — mesma origem, download garantido, e o Bearer token continua no header
// (URL com token em query string está fora de cogitação).
postsRouter.get('/:id/export-file/:jobId/download', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const jobId = req.params.jobId as string;
    const job = await deckExportQueue.getJob(jobId);
    if (!job) throw createError(404, 'Job de export não encontrado');
    if (job.data.userId !== req.user?.userId || job.data.postId !== req.params.id) {
      throw createError(403, 'Este export não pertence a você.');
    }

    const state = await job.getState();
    if (state !== 'completed') throw createError(409, 'O export ainda não terminou.');

    // Mesma releitura anti-corrida do endpoint de status.
    let rv = job.returnvalue as { url?: string; fileName?: string } | null;
    if (!rv?.url) rv = ((await deckExportQueue.getJob(jobId))?.returnvalue ?? null) as typeof rv;
    if (!rv?.url) throw createError(500, 'Export sem arquivo associado.');

    const upstream = await fetch(rv.url);
    if (!upstream.ok || !upstream.body) throw createError(502, 'Não consegui buscar o arquivo no storage.');

    const fileName = (rv.fileName ?? 'deck').replace(/["\r\n]/g, '');
    res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    const len = upstream.headers.get('content-length');
    if (len) res.setHeader('Content-Length', len);

    Readable.fromWeb(upstream.body as WebReadableStream).pipe(res);
  } catch (error) {
    next(error);
  }
});

// POST /api/posts/:id/export-canva — ENFILEIRA o export e devolve o jobId.
//
// Antes esta rota renderizava e subia os slides dentro da requisição, e o
// frontend a chamava num laço, uma vez por slide. Um deck de 200 slides eram 200
// requisições, cada uma com um render full-res no chromium: timeout na certa e
// risco de OOM. Agora a resposta é imediata e o trabalho roda na fila.
postsRouter.post('/:id/export-canva', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id as string;
    const { slideIndex, mode, confirmarRascunho } = parseBody(exportCanvaSchema, req.body ?? {});
    const userId = req.user?.userId;

    const post = await prisma.post.findFirst({
      where: { id, brand: brandMemberFilter(userId, EDITORS) },
      include: {
        slides: { orderBy: { position: 'asc' } },
      },
    });

    if (!post) throw createError(404, 'Post não encontrado');
    assertDeliverable(post.content, 'exportar para o Canva', confirmarRascunho);

    // Validação barata + enfileiramento: lib/exportJobs.ts, a mesma do MCP.
    let requested;
    try {
      requested = await requestCanvaExport(post as unknown as ExportablePost, userId!, { slideIndex, mode });
    } catch (err) {
      if (err instanceof CanvaNotConnectedError) {
        return res.status(401).json({
          error: { code: 'CANVA_NOT_CONNECTED', message: 'Canva não conectado para este usuário' },
        });
      }
      throw err;
    }

    res.status(202).json({ data: requested });
  } catch (error) {
    next(error);
  }
});

// GET /api/posts/:id/export-canva/:jobId — progresso do export.
postsRouter.get('/:id/export-canva/:jobId', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const status = await readCanvaExportStatus(req.params.jobId as string, req.user!.userId, req.params.id as string);
    res.json({ data: status });
  } catch (error) {
    next(error);
  }
});
