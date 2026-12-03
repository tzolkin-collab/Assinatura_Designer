import type { Prisma } from '@prisma/client';
import prisma from '../infra/prisma.js';
import { isRecord } from '../infra/utils.js';
import { buildSlideDocument, type HtmlDesignSlide } from './htmlDesign.js';
import { logger } from '../infra/logger.js';

/** Linha da tabela relacional `slides` (a fonte de verdade de cada slide). */
interface SlideRow {
  id: string;
  position: number;
  contentJson: unknown;
  metadata?: unknown;
}

/** Post com a relação `slides` incluída. `content` fica `unknown`: o formato varia
 *  por `kind` (ir-design, html-design, ...) e quem lê já estreita o tipo. */
export interface PostWithSlides {
  content: unknown;
  slides?: SlideRow[];
  [key: string]: unknown;
}

/** Conteúdo do post, visto de dentro deste módulo. */
interface PostContent {
  kind?: string;
  slides?: unknown[];
  ir?: { slides?: unknown[]; [key: string]: unknown };
  width?: unknown;
  height?: unknown;
  fonts?: unknown;
  [key: string]: unknown;
}

/**
 * Rebuilds the unified post.content.slides array from individual rows in the relational Slide table.
 * This guarantees 100% backward compatibility with the frontend and the rest of the application
 * that expects a single consolidated Post object.
 */
// Sobrecarga: post não-nulo entra, post não-nulo sai. Sem isto, todo chamador que já
// checou o 404 antes teria de repetir a checagem de null.
export function mergeSlidesIntoPost(post: PostWithSlides): PostWithSlides;
export function mergeSlidesIntoPost(post: PostWithSlides | null): PostWithSlides | null;
export function mergeSlidesIntoPost(post: PostWithSlides | null): PostWithSlides | null {
  if (!post) return null;

  // Deep clone to avoid mutating Prisma objects or cache
  const cloned = JSON.parse(JSON.stringify(post)) as PostWithSlides;
  const content = cloned.content;

  if (isRecord(content)) {
    const slidesRelation = (cloned.slides ?? []) as SlideRow[];

    // Tabela relacional vazia = post ANTERIOR à migração, cujos slides moram no blob
    // `content`. Sobrescrever com [] apagava esses slides na leitura: o deck existia
    // no banco e chegava vazio em quem lê. Era isto que derrubava export de PDF/ZIP e
    // Canva ("Este design ainda não tem slides") em todo o acervo html-design antigo.
    // Post moderno nunca cai aqui com slides no blob — `savePostContent` os retira ao
    // gravar, então não há risco de ressuscitar slide velho por cima de uma edição.
    if (slidesRelation.length === 0) return cloned;

    // Sort slides by their position/index
    slidesRelation.sort((a, b) => a.position - b.position);

    const typedContent = content as PostContent;

    if (typedContent.kind === 'ir-design') {
      if (!isRecord(typedContent.ir)) typedContent.ir = {};
      typedContent.ir.slides = slidesRelation.map((s) =>
        isRecord(s.contentJson) ? s.contentJson : {},
      );
    } else {
      // Map database fields to the format expected by the frontend
      typedContent.slides = slidesRelation.map((s) => ({
        ...(isRecord(s.contentJson) ? s.contentJson : {}),
        id: s.id,
        metadata: s.metadata || undefined,
      }));
    }
  }

  return cloned;
}

/**
 * Grava o conteúdo do post do jeito certo: os slides vão para a tabela relacional
 * (fonte de verdade) e saem do blob `content`, que só guarda o envelope. Salvar o
 * blob com os slides dentro faz o `mergeSlidesIntoPost` sobrescrever a edição com
 * os slides antigos na próxima leitura.
 */
export async function persistPostContent(postId: string, content: unknown): Promise<void> {
  if (!isRecord(content)) {
    await prisma.post.update({
      where: { id: postId },
      data: { content: content as Prisma.InputJsonValue },
    });
    return;
  }

  const typed = content as PostContent;
  const isHtml = typed.kind === 'html-design' && Array.isArray(typed.slides);
  const isIr = typed.kind === 'ir-design' && isRecord(typed.ir) && Array.isArray(typed.ir.slides);

  if (!isHtml && !isIr) {
    await prisma.post.update({
      where: { id: postId },
      data: { content: content as Prisma.InputJsonValue },
    });
    return;
  }

  await syncPostSlides(postId, content);

  const contentToSave: PostContent = isIr
    ? { ...typed, ir: { ...typed.ir } }
    : { ...typed };

  if (isIr) delete (contentToSave.ir as Record<string, unknown>).slides;
  else delete contentToSave.slides;

  await prisma.post.update({
    where: { id: postId },
    data: { content: contentToSave as Prisma.InputJsonValue },
  });
}

/**
 * Synchronizes the slides array inside a Post's content object back into individual
 * rows in the relational Slide table. Performs update-in-place to minimize database churn.
 */
export async function syncPostSlides(postId: string, content: unknown): Promise<void> {
  if (!isRecord(content)) return;
  const typed = content as PostContent;

  const isHtml = typed.kind === 'html-design' && Array.isArray(typed.slides);
  const isIr = typed.kind === 'ir-design' && isRecord(typed.ir) && Array.isArray(typed.ir.slides);

  if (!isHtml && !isIr) {
    return;
  }

  const width = Number(typed.width) || 1080;
  const height = Number(typed.height) || 1080;
  const fonts = (Array.isArray(typed.fonts) ? typed.fonts : ['Inter']) as string[];
  const slides = (isIr ? typed.ir!.slides! : typed.slides!) as Record<string, unknown>[];

  // Executa todas as mutações em uma única transação para evitar deck parcial em corrida/falha.
  await prisma.$transaction(async (tx) => {
    const existingSlides = await tx.slide.findMany({
      where: { postId },
    });

    const existingMap = new Map(existingSlides.map((s) => [s.position, s]));
    const processedPositions = new Set<number>();

    for (let i = 0; i < slides.length; i++) {
      const slideContent = slides[i];
      processedPositions.add(i);

      const existing = existingMap.get(i);
      let htmlDoc = '';

      try {
        // O slide vem do JSON do post (html-design). O compilador valida/normaliza.
        if (!isIr) {
          htmlDoc = buildSlideDocument(slideContent as unknown as HtmlDesignSlide, fonts, width, height);
        }
      } catch (e) {
        logger.error('Falha ao compilar slide para cache de render', {
          slideIndex: i,
          error: e instanceof Error ? e.message : String(e),
        });
      }

      // Não sobrescreve um htmlRender bom com string vazia se a compilação falhar.
      const htmlRenderValue = htmlDoc ? htmlDoc : existing?.htmlRender ?? null;

      if (existing) {
        const metadataValue = slideContent.metadata !== undefined ? slideContent.metadata : existing.metadata;
        // Linha idêntica não vai ao banco: num deck grande, mexer num slide não regrava os outros.
        if (
          existing.htmlRender === htmlRenderValue &&
          sameJson(existing.contentJson, slideContent) &&
          sameJson(existing.metadata, metadataValue)
        ) {
          continue;
        }
        await tx.slide.update({
          where: { id: existing.id },
          data: {
            contentJson: slideContent as Prisma.InputJsonValue,
            htmlRender: htmlRenderValue,
            metadata: metadataValue as Prisma.InputJsonValue,
          },
        });
      } else {
        await tx.slide.create({
          data: {
            postId,
            position: i,
            contentJson: slideContent as Prisma.InputJsonValue,
            htmlRender: htmlRenderValue,
            metadata: (slideContent.metadata ?? {}) as Prisma.InputJsonValue,
          },
        });
      }
    }

    const slidesToDelete = existingSlides
      .filter((s) => !processedPositions.has(s.position))
      .map((s) => s.id);

    if (slidesToDelete.length > 0) {
      await tx.slide.deleteMany({
        where: { id: { in: slidesToDelete } },
      });
    }
  }, slideSyncTransactionOptions(slides.length));
}

/**
 * O padrão do Prisma para transação interativa é 5 s. Duplicar, mover ou excluir um slide desloca
 * todos os seguintes: num deck de 18 slides, com o banco em outra rede, isso passou de 5 s e a
 * operação inteira era desfeita com erro 500. O teto cresce com o deck e para em 2 minutos.
 */
export function slideSyncTransactionOptions(slideCount: number): { maxWait: number; timeout: number } {
  const perSlideMs = 1_500;
  return { maxWait: 10_000, timeout: Math.min(120_000, Math.max(20_000, slideCount * perSlideMs)) };
}

/** Igualdade de JSON que ignora a ordem das chaves (o `jsonb` do Postgres devolve em outra ordem). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  }
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  // `undefined` não existe em JSON: chave com undefined é chave ausente.
  const ka = Object.keys(ra).filter((k) => ra[k] !== undefined);
  const kb = Object.keys(rb).filter((k) => rb[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => k in rb && sameJson(ra[k], rb[k]));
}
