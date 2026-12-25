import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import prisma from '../infra/prisma.js';
import multer from 'multer';
import { deleteFromR2 } from '../infra/r2.js';
import { createError } from '../middleware/errorHandler.js';
import { requireBrandRole, ANY_MEMBER, EDITORS, type BrandRequest } from '../middleware/brandAccess.js';
import { parseBody } from '../infra/validate.js';
import { CanvaExportStageError, exportCanvaDesignImages } from '../integrations/canvaDesignImages.js';
import { InvalidSvgError } from '../media/svgSanitize.js';
import { storeBrandAsset } from '../media/assetStore.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { SVG_SANITIZE_RATE_LIMIT } from '../media/svgSanitizeRateLimit.js';
import { logger } from '../infra/logger.js';

export const assetsRouter = Router({ mergeParams: true });
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
/** Etiqueta que a tela usa para 'referência visual': a mesma que o Cérebro lê como moodboard. */
const REFERENCE_TAG = 'moodboard';

const importBase64Schema = z.object({
  attachments: z.array(z.object({
    name: z.string().min(1),
    mimeType: z.string().min(1),
    dataBase64: z.string().min(1),
  })).min(1).max(20),
  // De onde os attachments vieram — o frontend sabe (é o popup que chamou),
  // o backend não tem como inferir. 'upload' cobriria import genérico futuro.
  source: z.enum(['drive', 'asana', 'upload']).default('upload'),
});


// GET /api/brands/:slug/assets
assetsRouter.get('/', requireBrandRole(ANY_MEMBER), async (req: BrandRequest, res: Response, next: NextFunction) => {
  try {
    const brand = req.brand!;
    const rawLimit = Number.parseInt(String(req.query.limit ?? ''), 10);
    const rawOffset = Number.parseInt(String(req.query.offset ?? ''), 10);
    const take = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 500;
    const skip = Number.isFinite(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

    const assets = await prisma.asset.findMany({
      where: { brandId: brand.id },
      orderBy: { createdAt: 'desc' },
      take,
      skip,
    });
    res.json({ data: assets });
  } catch (error) {
    next(error);
  }
});

// POST /api/brands/:slug/assets
// Rate limit compartilhado com as outras rotas que chamam sanitizeSvg — ver
// lib/svgSanitizeRateLimit.ts (blocker B: pool piscina saturado por uma única conta).
assetsRouter.post('/', rateLimit(SVG_SANITIZE_RATE_LIMIT), requireBrandRole(EDITORS), upload.single('file'), async (req: BrandRequest, res: Response, next: NextFunction) => {
  try {
    const { userId } = req.user!;
    const file = req.file;

    if (!file) throw createError(400, 'Nenhum arquivo enviado.');

    const brand = req.brand!;

    const asset = await storeBrandAsset({
      brandId: brand.id,
      userId,
      buffer: file.buffer,
      fileName: file.originalname,
      mimeType: file.mimetype,
    });
    res.status(201).json({ data: asset });
  } catch (error) {
    next(error);
  }
});

// POST /api/brands/:slug/assets/import-base64 — importa arquivos já baixados em
// base64 (Drive/Asana) pro pool de assets da marca. O frontend reaproveita os
// mesmos popups da Fábrica (DrivePopup/AsanaPopup), que já resolvem OAuth e
// devolvem `attachments` nesse formato — aqui só falta persistir no R2 + Asset.
assetsRouter.post('/import-base64', rateLimit(SVG_SANITIZE_RATE_LIMIT), requireBrandRole(EDITORS), async (req: BrandRequest, res: Response, next: NextFunction) => {
  try {
    const { userId } = req.user!;
    const brand = req.brand!;
    const { attachments, source } = parseBody(importBase64Schema, req.body ?? {});

    const created = [];
    for (const att of attachments) {
      let buffer: Buffer;
      try {
        buffer = Buffer.from(att.dataBase64, 'base64');
      } catch {
        continue; // base64 inválido: pula este item, não derruba o lote inteiro
      }
      if (buffer.length === 0 || buffer.length > MAX_IMPORT_BYTES) continue;

      // Mesma regra do upload direto. Aqui um SVG inválido só tira ESTE item do lote
      // (como base64 inválido), em vez de derrubar os outros.
      let asset;
      try {
        asset = await storeBrandAsset({
          brandId: brand.id,
          userId,
          buffer,
          fileName: att.name,
          mimeType: att.mimeType,
          source,
          tags: [source],
        });
      } catch (err) {
        if (err instanceof InvalidSvgError) {
          logger.warn('[Assets] import-base64: anexo ignorado', {
            fileName: att.name,
            error: err.message,
          });
          continue;
        }
        throw err;
      }
      created.push(asset);
    }

    if (created.length === 0) throw createError(400, 'Nenhum arquivo pôde ser importado.');

    res.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

// POST /api/brands/:slug/assets/import-canva/:designId — exporta um design do
// Canva do usuário (PNG) e importa pro pool de assets da marca. O Canva é
// conector por-usuário (não por-marca): quem exporta é sempre o requester
// (req.user), o pool que recebe é a marca da URL.
assetsRouter.post('/import-canva/:designId', requireBrandRole(EDITORS), async (req: BrandRequest, res: Response, next: NextFunction) => {
  try {
    const { userId } = req.user!;
    const brand = req.brand!;
    const designId = req.params.designId as string;
    const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim() : `Canva ${designId.slice(0, 8)}`;
    // Como referência, o design entra para a IA VER a linguagem (etiqueta moodboard) e fica fora das fotos usáveis.
    const asReference = req.body?.asReference === true;

    let pages;
    try {
      pages = await exportCanvaDesignImages(userId, designId);
    } catch (err) {
      if (err instanceof CanvaExportStageError) {
        const prefix = err.stage === 'start'
          ? 'Falha ao iniciar export do Canva: '
          : err.stage === 'job'
            ? 'Export do Canva falhou: '
            : '';
        throw createError(502, `${prefix}${err.message}`);
      }
      throw err;
    }

    const created = [];
    for (const page of pages) {
      const name = pages.length > 1 ? `${title} - página ${page.index + 1}.png` : `${title}.png`;
      const asset = await storeBrandAsset({
        brandId: brand.id,
        userId,
        buffer: page.buffer,
        fileName: name,
        mimeType: 'image/png',
        source: 'canva',
        tags: asReference ? ['canva', REFERENCE_TAG] : ['canva'],
      });
      created.push(asset);
    }

    if (created.length === 0) throw createError(502, 'Nenhuma página do design pôde ser importada.');

    res.status(201).json({ data: created });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/brands/:brandId/assets/:assetId
assetsRouter.delete('/:assetId', requireBrandRole(EDITORS), async (req: BrandRequest, res: Response, next: NextFunction) => {
  try {
    const assetId = req.params.assetId as string;
    const brand = req.brand!;

    // Escopado à marca: sem o brandId aqui, qualquer membro apagaria asset de outra marca.
    const asset = await prisma.asset.findFirst({
      where: { id: assetId, brandId: brand.id },
      select: { id: true, url: true },
    });
    if (!asset) throw createError(404, 'Asset não encontrado nesta marca.');

    await prisma.asset.delete({ where: { id: asset.id } });

    // Apaga o objeto no R2. Se falhar, a linha já saiu do banco: o arquivo vira lixo
    // pago, mas o usuário não fica com um asset zumbi na biblioteca. Logamos para
    // permitir uma limpeza posterior.
    try {
      await deleteFromR2(asset.url);
    } catch (r2Err) {
      logger.error('[Assets] falha ao apagar objeto no R2', {
        url: asset.url,
        error: (r2Err as Error).message,
      });
    }

    res.json({ message: 'Asset deletado.' });
  } catch (error) {
    next(error);
  }
});

// PATCH /api/brands/:brandId/assets/:assetId
const patchAssetSchema = z.object({
  name: z.string().trim().min(1).optional(),
  folderId: z.string().nullable().optional(),
  /** true marca o arquivo como referência visual (a IA vê, não usa num slide); false desmarca. */
  reference: z.boolean().optional(),
});

assetsRouter.patch('/:assetId', requireBrandRole(EDITORS), async (req: BrandRequest, res: Response, next: NextFunction) => {
  try {
    const assetId = req.params.assetId as string;
    const brand = req.brand!;
    const { name, folderId, reference } = parseBody(patchAssetSchema, req.body);

    const asset = await prisma.asset.findFirst({
      where: { id: assetId, brandId: brand.id },
      select: { id: true, tags: true },
    });
    if (!asset) throw createError(404, 'Asset não encontrado nesta marca.');

    if (folderId) {
      const folder = await prisma.folder.findFirst({
        where: { id: folderId, brandId: brand.id, type: 'MEDIA' },
        select: { id: true },
      });
      if (!folder) throw createError(404, 'Pasta pai não encontrada ou não é do tipo MEDIA.');
    }

    const updated = await prisma.asset.update({
      where: { id: asset.id },
      data: {
        name,
        folderId,
        ...(reference === undefined
          ? {}
          : {
              tags: reference
                ? [...new Set([...(asset.tags ?? []), REFERENCE_TAG])]
                : (asset.tags ?? []).filter((t) => t !== REFERENCE_TAG),
            }),
      },
    });

    res.json({ data: updated });
  } catch (error) {
    next(error);
  }
});

// POST /api/brands/:brandId/assets/:assetId/export-canva
assetsRouter.post('/:assetId/export-canva', requireBrandRole(EDITORS), async (req: BrandRequest, res: Response, next: NextFunction) => {
  try {
    const { userId } = req.user!;
    const brand = req.brand!;
    const assetId = req.params.assetId as string;

    const asset = await prisma.asset.findFirst({
      where: { id: assetId, brandId: brand.id },
    });
    if (!asset) throw createError(404, 'Asset não encontrado nesta marca.');

    // 1. Baixar o arquivo do R2 para a memória
    const fileRes = await fetch(asset.url);
    if (!fileRes.ok) throw createError(502, 'Falha ao recuperar o arquivo do armazenamento.');
    const buffer = Buffer.from(await fileRes.arrayBuffer());

    // 2. Fazer upload para o Canva (requer que o usuário tenha vinculado o Canva)
    const { uploadAssetAndWait, createDesign, parseDesignResponse } = await import('../integrations/canvaClient.js');
    let canvaAssetId: string;
    try {
      canvaAssetId = await uploadAssetAndWait(userId, buffer, asset.name, asset.fileType || 'image/png');
    } catch (err) {
      throw createError(502, `Falha ao subir arquivo pro Canva: ${(err as Error).message}`);
    }

    // 3. Criar um novo design com a imagem
    let designUrl: string | undefined;
    try {
      const designResult = await createDesign(userId, {
        title: asset.name,
        asset_id: canvaAssetId,
      });
      const parsed = parseDesignResponse(designResult);
      designUrl = parsed.url;
    } catch (err) {
      throw createError(502, `Falha ao criar design no Canva: ${(err as Error).message}`);
    }

    res.json({ data: { url: designUrl } });
  } catch (error) {
    next(error);
  }
});
