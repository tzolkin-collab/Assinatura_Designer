import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { Request, Response, NextFunction } from 'express';

const mockCaptureException = vi.hoisted(() => vi.fn().mockResolvedValue(false));
const mockLogger = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../../infra/logger.js', () => ({ logger: mockLogger }));
vi.mock('../../infra/sentry.js', () => ({ captureException: mockCaptureException }));

import { errorHandler, createError, AppError } from '../../middleware/errorHandler.js';

describe('createError', () => {
  it('should create an error with message and statusCode', () => {
    const error = createError(404, 'Not Found');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('Not Found');
    expect(error.statusCode).toBe(404);
    expect(error.code).toBeUndefined();
  });

  it('should create an error with message, statusCode, and code', () => {
    const error = createError(400, 'Bad Request', 'INVALID_INPUT');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('Bad Request');
    expect(error.statusCode).toBe(400);
    expect(error.code).toBe('INVALID_INPUT');
  });
});

describe('errorHandler middleware', () => {
  let mockRequest: Partial<Request>;
  let mockResponse: Partial<Response>;
  let mockNext: NextFunction;

  const originalEnv = process.env.NODE_ENV;

  beforeEach(() => {
    mockRequest = { method: 'GET', originalUrl: '/api/test' };
    mockResponse = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn(),
    };
    mockNext = vi.fn();
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    vi.restoreAllMocks();
  });

  it('inclui mensagem e stack trace na resposta quando NODE_ENV e development', () => {
    process.env.NODE_ENV = 'development';

    const err = new Error('Test error') as AppError;
    err.stack = 'Error stack trace details';

    errorHandler(err, mockRequest as Request, mockResponse as Response, mockNext);

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    expect(mockResponse.json).toHaveBeenCalledWith({
      error: {
        message: 'Test error',
        code: 'INTERNAL_ERROR',
        stack: 'Error stack trace details',
      },
    });
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
    expect(mockLogger.error).toHaveBeenCalledTimes(1);
  });

  // Igualdade exata de propósito: se `stack` ou detalhes internos de erro 500 vazarem em producao, este teste quebra.
  it('oculta mensagem interna e stack trace no 500 quando NODE_ENV e production', () => {
    process.env.NODE_ENV = 'production';

    const err = new Error('SQL syntax error near SELECT password FROM users') as AppError;
    err.stack = 'Sensitive stack trace';

    errorHandler(err, mockRequest as Request, mockResponse as Response, mockNext);

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    expect(mockResponse.json).toHaveBeenCalledWith({
      error: {
        message: 'Internal server error',
        code: 'INTERNAL_ERROR',
      },
    });
    expect(mockCaptureException).toHaveBeenCalledTimes(1);
  });

  it('preserva mensagem de erro 4xx em production sem expor stack', () => {
    process.env.NODE_ENV = 'production';

    const err = createError(400, 'Campo obrigatório ausente', 'BAD_REQUEST');

    errorHandler(err, mockRequest as Request, mockResponse as Response, mockNext);

    expect(mockResponse.status).toHaveBeenCalledWith(400);
    expect(mockResponse.json).toHaveBeenCalledWith({
      error: {
        message: 'Campo obrigatório ausente',
        code: 'BAD_REQUEST',
      },
    });
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it('usa statusCode, code e message do erro quando fornecidos', () => {
    const err = createError(400, 'Bad request', 'BAD_REQUEST');

    errorHandler(err, mockRequest as Request, mockResponse as Response, mockNext);

    expect(mockResponse.status).toHaveBeenCalledWith(400);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          message: 'Bad request',
          code: 'BAD_REQUEST',
        }),
      })
    );
  });

  it('cai para 500 e "Internal server error" quando o erro vem vazio', () => {
    const err = {} as AppError;

    errorHandler(err, mockRequest as Request, mockResponse as Response, mockNext);

    expect(mockResponse.status).toHaveBeenCalledWith(500);
    expect(mockResponse.json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          message: 'Internal server error',
          code: 'INTERNAL_ERROR',
        }),
      })
    );
  });
});
