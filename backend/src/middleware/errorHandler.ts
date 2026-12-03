import type { Request, Response, NextFunction } from 'express';
import { logger } from '../infra/logger.js';
import { captureException } from '../infra/sentry.js';

export interface AppError extends Error {
  statusCode?: number;
  code?: string;
}

export const errorHandler = (
  err: AppError,
  req: Request,
  res: Response,
  _next: NextFunction,
) => {
  // InvalidSvgError (lib/svgSanitize) não conhece HTTP: quem decide é a borda. SVG que
  // não é SVG é erro do cliente, não do servidor.
  const statusCode = err.statusCode || (err.code === 'INVALID_SVG' ? 400 : 500);
  const rawMessage = err.message || 'Internal server error';
  const isProd = process.env.NODE_ENV === 'production';
  const clientMessage = isProd && statusCode >= 500 ? 'Internal server error' : rawMessage;

  logger.error('Erro HTTP', {
    statusCode,
    code: err.code || 'INTERNAL_ERROR',
    method: req.method,
    path: req.originalUrl || req.url,
    error: rawMessage,
    ...(statusCode >= 500 && err.stack ? { stack: err.stack } : {}),
  });

  if (statusCode >= 500) {
    void captureException(err, {
      statusCode,
      code: err.code || 'INTERNAL_ERROR',
      method: req.method,
      path: req.originalUrl || req.url,
    });
  }

  res.status(statusCode).json({
    error: {
      message: clientMessage,
      code: err.code || 'INTERNAL_ERROR',
      ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
    },
  });
};

export const createError = (statusCode: number, message: string, code?: string): AppError => {
  const error = new Error(message) as AppError;
  error.statusCode = statusCode;
  error.code = code;
  return error;
};
