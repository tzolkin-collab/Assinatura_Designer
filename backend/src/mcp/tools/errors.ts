import { ToolUserError } from './types.js';

/**
 * Converts 4xx domain errors from shared `design/` or `media/` helpers into
 * agent-friendly `ToolUserError`; rethrows unexpected 5xx/internal errors as-is.
 */
export function rethrowAsToolError(err: unknown, code: string): never {
  const status = (err as { statusCode?: number }).statusCode;
  if (err instanceof Error && status !== undefined && status >= 400 && status < 500) {
    throw new ToolUserError(err.message, code);
  }
  throw err;
}
