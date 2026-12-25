import { createError } from '../middleware/errorHandler.js';

/**
 * Lê o corpo de uma resposta `fetch` com teto estrito em bytes, verificando tanto o
 * header `Content-Length` quanto os chunks efetivos recebidos pelo stream — evitando
 * OOM em downloads externos sem tamanho declarado (ex.: exportação PDF do Google Drive
 * ou anexos gigantes).
 */
export async function readResponseBufferWithLimit(
  res: Response,
  maxBytes: number,
  label = 'arquivo remoto',
): Promise<Buffer> {
  const headerLen = Number(res.headers.get('content-length') || '0');
  if (Number.isFinite(headerLen) && headerLen > maxBytes) {
    throw createError(413, `${label} excede o limite de ${Math.round(maxBytes / (1024 * 1024))}MB.`);
  }

  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) {
      throw createError(413, `${label} excede o limite de ${Math.round(maxBytes / (1024 * 1024))}MB.`);
    }
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw createError(413, `${label} excede o limite de ${Math.round(maxBytes / (1024 * 1024))}MB.`);
      }
      chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, total);
}
