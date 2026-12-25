import { Router, Response, NextFunction } from 'express';
import { PutObjectCommand } from '@aws-sdk/client-s3';
import crypto from 'crypto';
import multer from 'multer';
import { config } from '../config.js';
import { createError } from '../middleware/errorHandler.js';
import type { AuthRequest } from '../middleware/auth.js';
import {
  normalizeImage,
  isSupportedMimeType,
  ACCEPTED_MIME_TYPES,
} from '../media/imageNormalizer.js';
import { assertR2Configured, s3, uploadFileToR2 } from '../infra/r2.js';
import { prepareStorableFile } from '../media/svgSanitize.js';
import {
  Base64ImageTooLargeError,
  InvalidBase64ImageError,
  parseRawBase64Buffer,
} from '../media/base64Image.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { SVG_SANITIZE_RATE_LIMIT } from '../media/svgSanitizeRateLimit.js';

export const uploadRouter = Router();

const MAX_LOGO_BYTES = 8 * 1024 * 1024;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const svgSanitizeRateLimit = rateLimit(SVG_SANITIZE_RATE_LIMIT);

// POST /api/upload - Rota genérica para uploads avulsos (ex: pelo Editor no Frontend)
uploadRouter.post('/', svgSanitizeRateLimit, upload.single('file'), async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    assertR2Configured();
    const file = req.file;
    if (!file) throw createError(400, 'Nenhum arquivo enviado.');

    const prepared = await prepareStorableFile({ buffer: file.buffer, fileName: file.originalname, mimeType: file.mimetype });

    const url = await uploadFileToR2(
      prepared.buffer,
      file.originalname,
      prepared.mimeType,
      'uploads/general',
    );

    res.status(201).json({ data: { url } });
  } catch (error) {
    next(error);
  }
});

uploadRouter.post('/logo', svgSanitizeRateLimit, async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    assertR2Configured();

    const { data, mimeType } = req.body;

    if (!data || typeof data !== 'string') throw createError(400, 'Image data is required');
    if (!mimeType || typeof mimeType !== 'string') throw createError(400, 'mimeType is required');

    if (!isSupportedMimeType(mimeType)) {
      throw createError(
        400,
        `Tipo não suportado: ${mimeType}. Aceitos: ${ACCEPTED_MIME_TYPES.join(', ')}`
      );
    }

    let inputBuffer: Buffer;
    try {
      inputBuffer = parseRawBase64Buffer(data, MAX_LOGO_BYTES);
    } catch (err) {
      if (err instanceof Base64ImageTooLargeError) throw createError(413, 'Imagem muito grande: limite de 8MB');
      if (err instanceof InvalidBase64ImageError) throw createError(400, err.message);
      throw err;
    }

    const normalized = await normalizeImage(inputBuffer, mimeType);
    const key = `logos/${crypto.randomUUID()}.${normalized.extension}`;

    await s3.send(new PutObjectCommand({
      Bucket: config.r2BucketName,
      Key: key,
      Body: normalized.buffer,
      ContentType: normalized.mimeType,
    }));

    res.json({
      data: {
        url: `${config.r2PublicUrl}/${key}`,
        mimeType: normalized.mimeType,
        width: normalized.width,
        height: normalized.height,
        wasConverted: normalized.wasConverted,
        originalMimeType: normalized.originalMimeType,
      },
    });
  } catch (error) {
    next(error);
  }
});
