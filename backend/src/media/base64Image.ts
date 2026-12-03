export interface ParsedBase64Image {
  mimeType: string;
  buffer: Buffer;
}

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Parses a base64 data URL (e.g. `data:image/png;base64,...`) and validates its size.
 * Returns null if the input is not a valid image data URL, or throws if it exceeds `maxBytes`.
 */
export function parseBase64Image(
  dataUrl: string,
  maxBytes: number = DEFAULT_MAX_BYTES,
): ParsedBase64Image | null {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return null;

  const mimeType = match[1]!;
  const buffer = Buffer.from(match[2]!, 'base64');
  if (buffer.byteLength > maxBytes) {
    throw new Base64ImageTooLargeError(maxBytes);
  }
  return { mimeType, buffer };
}

export class Base64ImageTooLargeError extends Error {
  readonly maxBytes: number;
  constructor(maxBytes: number) {
    super(`Imagem excede o limite de ${Math.round(maxBytes / (1024 * 1024))}MB`);
    this.name = 'Base64ImageTooLargeError';
    this.maxBytes = maxBytes;
  }
}

export class InvalidBase64ImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidBase64ImageError';
  }
}

/**
 * Decodes raw base64 or data-URI string into a Buffer, enforcing `maxBytes`.
 * Throws `InvalidBase64ImageError` (400) or `Base64ImageTooLargeError` (413).
 */
export function parseRawBase64Buffer(data: string, maxBytes: number): Buffer {
  const base64 = data.includes(',') ? data.split(',').pop() || '' : data;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 !== 0) {
    throw new InvalidBase64ImageError('Imagem inválida: envie um base64 válido');
  }
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length === 0) throw new InvalidBase64ImageError('Imagem inválida: payload vazio');
  if (buffer.length > maxBytes) throw new Base64ImageTooLargeError(maxBytes);
  return buffer;
}
