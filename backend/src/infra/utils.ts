import { z } from 'zod';

export type Rgb = [number, number, number];

/** Narrow type guard for plain object records (non-null, non-array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Async sleep helper. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Round a number to 4 decimal places (used in AI cost/budget calculations). */
export function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/** Case- and accent-insensitive text normalization for lookups/comparisons. */
export function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

/** Normalize a #RGB or #RRGGBB hex color to uppercase #RRGGBB, or null if invalid. */
export function normalizeHex(input: string): string | null {
  const m = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(input.trim());
  if (!m) return null;
  let hex = m[1]!;
  if (hex.length === 3) {
    hex = hex.split('').map((c) => c + c).join('');
  }
  return `#${hex.toUpperCase()}`;
}

/** Parse a #RGB or #RRGGBB hex string into an [r, g, b] tuple. */
export function hexToRgb(hex: string, allowShort = true): Rgb | null {
  const normalized = allowShort ? normalizeHex(hex) : (/^#?([0-9a-fA-F]{6})$/.test(hex.trim()) ? `#${hex.trim().replace(/^#/, '').toUpperCase()}` : null);
  if (!normalized) return null;
  const int = parseInt(normalized.slice(1), 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
}

/** Zod schema helper for trimmed strings up to `max` chars. */
export function trimmedString(max: number) {
  return z.string().trim().max(max);
}

/** Zod schema helper for optional trimmed strings up to `max` chars. */
export function optionalTrimmedString(max: number) {
  return z.string().trim().max(max).optional();
}
