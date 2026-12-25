// Export do deck INTEIRO como arquivo: PDF (uma página por slide) ou ZIP de PNGs.
//
// Até aqui o deck só saía do sistema em pedaços: um PNG por request (`/export?slide=N`)
// ou rasterizado dentro do Canva. Quem precisava levar a apresentação para uma reunião
// não tinha arquivo — tinha preview. É este módulo que fecha esse buraco.
//
// Duas decisões que valem explicação:
//
// 1. PDF por PRINT, não por screenshot. O mesmo documento HTML vai ao mesmo chromium,
//    mas por `page.pdf()` em vez de `page.screenshot()`. O texto continua texto: nítido
//    em qualquer zoom e selecionável — ao contrário do export para o Canva, que sobe o
//    slide como imagem e transforma cada letra em pixel.
//
// 2. Um documento isolado por slide, depois merge com pdf-lib. Concatenar os N slides
//    num único HTML seria um render só, mas o CSS de um slide vazaria no outro (o
//    `docAt` devolve documentos completos, com regras globais). Render por slide custa
//    mais tempo e não custa correção.
//
// A renderização é SEQUENCIAL de propósito: o gargalo é o chromium (o cluster do
// `htmlRaster` já limita concorrência pela memória da máquina), e disparar 200 slides
// de uma vez encheria a RAM de buffers full-res esperando a vez. Sequencial mantém a
// memória plana e o progresso honesto.

// archiver 8 é ESM puro: não existe mais a função `archiver('zip', ...)` — só as
// classes. Instanciar direto a ZipArchive é o caminho suportado hoje.
import { ZipArchive } from 'archiver';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import { A4_MM, isPrintFormat } from '../design/canvasSize.js';
import prisma from '../infra/prisma.js';
import { mergeSlidesIntoPost } from '../design/postHelper.js';
import { deckFontFaces, resolveRenderableDeckWithFonts, type RenderableDeck } from '../design/renderableDeck.js';
import { exportarMp4Arquivo, type MotionDeckSource } from './motionVideo.js';
import { renderHtmlToPng, renderHtmlToPdf } from './htmlRaster.js';
import { htmlDocsToPptx } from './htmlToPptx.js';
import { uploadFileToR2, uploadStreamFileToR2 } from '../infra/r2.js';
import { createError } from '../middleware/errorHandler.js';
import { logger } from '../infra/logger.js';

export type DeckExportFormat = 'pdf' | 'zip' | 'pptx' | 'html' | 'mp4';

const MIME_BY_FORMAT: Record<DeckExportFormat, string> = {
  pdf: 'application/pdf',
  zip: 'application/zip',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  html: 'application/zip',
  mp4: 'video/mp4',
};

const EXT_BY_FORMAT: Record<DeckExportFormat, string> = {
  pdf: 'pdf',
  // O conteúdo é um ZIP de verdade (vários slide-NN.png dentro) — extensão .png
  // fazia o download descer como "<titulo>-png.png", que não abre como imagem.
  zip: 'zip',
  pptx: 'pptx',
  html: 'zip',
  mp4: 'mp4',
};

export interface DeckExportParams {
  postId: string;
  /** Dono do pedido: o worker não sabe quem pediu, e o progresso não pode vazar. */
  userId: string;
  format: DeckExportFormat;
}

export interface DeckExportResult {
  url: string;
  fileName: string;
  format: DeckExportFormat;
  slides: number;
}

export type OnDeckProgress = (done: number, total: number) => Promise<void> | void;

/**
 * Carrega o deck renderizável do post. Funciona com um deck em GERAÇÃO: os slides
 * já prontos estão na tabela relacional e o `mergeSlidesIntoPost` remonta o IR a
 * partir dela — quem exporta no meio do caminho leva o que já existe.
 */
async function carregarDeck(postId: string): Promise<{ deck: RenderableDeck; titulo: string; content: unknown }> {
  const post = await prisma.post.findUnique({
    where: { id: postId },
    include: { slides: { orderBy: { position: 'asc' } } },
  });
  if (!post) throw createError(404, 'Post não encontrado');

  const content = mergeSlidesIntoPost(post).content;
  const deck = await resolveRenderableDeckWithFonts(content);
  if (!deck) {
    throw createError(400, 'Export disponível apenas para designs html-design');
  }
  if (deck.count === 0) throw createError(400, 'Este design ainda não tem slides.');

  const titulo = (post.name || `deck-${postId.slice(0, 8)}`).replace(/[^a-zA-Z0-9-_]+/g, '-').slice(0, 60);
  return { deck, titulo, content };
}

/** A4 em pontos de PDF (1 pt = 1/72 pol.): 210 x 297 mm. */
export const A4_PT = { width: (A4_MM.width / 25.4) * 72, height: (A4_MM.height / 25.4) * 72 } as const;

/**
 * `paginaA4`: o e-book sai com a página do PDF em A4 de verdade (210 x 297 mm), e não no tamanho do
 * canvas em pixels, que a 96 dpi daria uma folha de 328 mm. Quem imprime ou manda para a gráfica não
 * precisa escalar nada. A página do slide é EMBUTIDA como vetor: o texto continua texto.
 */
export async function exportarPdf(deck: RenderableDeck, onProgress?: OnDeckProgress, paginaA4 = false): Promise<Buffer> {
  const documento = await PDFDocument.create();

  for (let i = 0; i < deck.count; i++) {
    const pdfDoSlide = await renderHtmlToPdf(deck.docAt(i), { width: deck.width, height: deck.height });
    if (paginaA4) {
      const [embutida] = await documento.embedPdf(pdfDoSlide, [0]);
      const pagina = documento.addPage([A4_PT.width, A4_PT.height]);
      pagina.drawPage(embutida!, { x: 0, y: 0, width: A4_PT.width, height: A4_PT.height });
    } else {
      const origem = await PDFDocument.load(pdfDoSlide);
      const [pagina] = await documento.copyPages(origem, [0]);
      documento.addPage(pagina!);
    }

    await onProgress?.(i + 1, deck.count);
  }

  return Buffer.from(await documento.save());
}

async function streamZipToTempFile(
  store: boolean,
  populate: (zip: ZipArchive) => Promise<void>,
): Promise<string> {
  const tmpPath = path.join(os.tmpdir(), `assinatura-export-${randomUUID()}.zip`);
  const zip = new ZipArchive({ store });
  const out = fs.createWriteStream(tmpPath);

  const done = new Promise<void>((resolve, reject) => {
    out.on('close', () => resolve());
    out.on('error', reject);
    zip.on('error', reject);
  });

  zip.pipe(out);
  try {
    await populate(zip);
    await zip.finalize();
    await done;
    return tmpPath;
  } catch (err) {
    out.destroy();
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

async function exportarZipArquivo(deck: RenderableDeck, onProgress?: OnDeckProgress): Promise<string> {
  // `store: true`: PNG já é comprimido; gravar direto em arquivo temporário evita acumular 200 PNGs na RAM.
  return streamZipToTempFile(true, async (zip) => {
    const largura = String(deck.count).length;
    for (let i = 0; i < deck.count; i++) {
      const png = await renderHtmlToPng(deck.docAt(i), { width: deck.width, height: deck.height, maxDim: 0 });
      zip.append(png, { name: `slide-${String(i + 1).padStart(largura, '0')}.png` });
      await onProgress?.(i + 1, deck.count);
    }
  });
}

async function exportarHtmlArquivo(deck: RenderableDeck, onProgress?: OnDeckProgress): Promise<string> {
  return streamZipToTempFile(false, async (zip) => {
    const largura = String(deck.count).length;
    for (let i = 0; i < deck.count; i++) {
      const htmlDoc = deck.docAt(i);
      zip.append(htmlDoc, { name: `slide-${String(i + 1).padStart(largura, '0')}.html` });
      await onProgress?.(i + 1, deck.count);
    }
  });
}

/**
 * Roda o export e devolve a URL do arquivo no R2. O arquivo sobe para o storage em
 * vez de voltar na resposta porque quem pede é um job: o cliente faz polling e só
 * quer, no fim, um link para baixar (um PDF de 200 slides não pode viver na memória
 * do processo entre um request e outro).
 */
export async function runDeckExport(
  params: DeckExportParams,
  onProgress?: OnDeckProgress,
): Promise<DeckExportResult> {
  const { postId, format } = params;
  const { deck, titulo, content } = await carregarDeck(postId);

  logger.info('Export de deck iniciado', { postId, format, slides: deck.count });

  const ext = EXT_BY_FORMAT[format];
  const fileName = format === 'zip' ? `${titulo}-png.${ext}` : format === 'html' ? `${titulo}-html.${ext}` : `${titulo}.${ext}`;

  if (format === 'mp4') {
    // O vídeo usa o deck inteiro num documento só (é o que deixa um elemento atravessar de um slide
    // para o outro) e o roteiro de movimento da peça. O progresso é em quadros, não em slides.
    const c = content as { fonts?: unknown; slides: Array<{ html: string; css?: string }>; live?: unknown };
    const source: MotionDeckSource = { width: deck.width, height: deck.height, fonts: c.fonts, slides: c.slides, live: c.live };
    const { tmpPath, info } = await exportarMp4Arquivo(source, await deckFontFaces(content), onProgress);
    try {
      const uploaded = await uploadStreamFileToR2(tmpPath, fileName, MIME_BY_FORMAT[format], 'exports');
      logger.info('Export de deck concluído', { postId, format, slides: deck.count, bytes: uploaded.bytes, seconds: info.duration });
      return { url: uploaded.url, fileName, format, slides: deck.count };
    } finally {
      await fs.promises.unlink(tmpPath).catch(() => {});
    }
  }

  if (format === 'zip' || format === 'html') {
    const tmpPath = format === 'zip'
      ? await exportarZipArquivo(deck, onProgress)
      : await exportarHtmlArquivo(deck, onProgress);
    try {
      const uploaded = await uploadStreamFileToR2(tmpPath, fileName, MIME_BY_FORMAT[format], 'exports');
      logger.info('Export de deck concluído', { postId, format, slides: deck.count, bytes: uploaded.bytes });
      return { url: uploaded.url, fileName, format, slides: deck.count };
    } finally {
      await fs.promises.unlink(tmpPath).catch(() => {});
    }
  }

  let buffer: Buffer;
  if (format === 'pdf') {
    buffer = await exportarPdf(deck, onProgress, isPrintFormat((content as { format?: unknown } | null)?.format));
  } else {
    // PPTX editável: scan de DOM → elementos nativos (texto continua texto).
    const docs = Array.from({ length: deck.count }, (_, i) => deck.docAt(i));
    const { buffer: pptxBuffer, stats } = await htmlDocsToPptx(docs, deck.width, deck.height, titulo, onProgress);
    logger.info('PPTX gerado', { postId, slides: stats.length, stats });
    buffer = pptxBuffer;
  }

  const url = await uploadFileToR2(buffer, fileName, MIME_BY_FORMAT[format], 'exports');

  logger.info('Export de deck concluído', { postId, format, slides: deck.count, bytes: buffer.length });

  return { url, fileName, format, slides: deck.count };
}
