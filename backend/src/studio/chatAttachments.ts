import { uploadFileToR2 } from '../infra/r2.js';
import { prepareStorableFile } from '../media/svgSanitize.js';
import { logger } from '../infra/logger.js';
import type { ChatAttachment } from './sessionStore.js';

const MAX_INLINE_TEXT_CHARS = 300_000;

function isTextLikeAttachment(a: Pick<ChatAttachment, 'name' | 'mimeType'>): boolean {
  return (a.mimeType ?? '').startsWith('text/') || /\.(txt|md|markdown|csv)$/i.test(a.name ?? '');
}

/**
 * Remove o `dataBase64` pesado de anexos que já possuem `url` no R2 (ou texto
 * pequeno já extraído), evitando multiplicar megabytes no Redis, WS e Postgres.
 */
export function stripUploadedBase64(attachments?: ChatAttachment[]): ChatAttachment[] | undefined {
  if (!attachments || attachments.length === 0) return attachments;
  return attachments.map((a) => {
    if (!a.url && !a.textContent) return a;
    const { dataBase64: _dropped, ...rest } = a;
    return rest;
  });
}

/**
 * Sobe cada foto anexada no chat pro R2 assim que chega — antes ela só existia como
 * base64 dentro da mensagem: o cérebro via só o NOME do arquivo em texto (nunca o
 * pixel), e a geração nunca tinha como usá-la (nenhuma URL real pra embutir num
 * <img>). Com a URL em mãos, os dois casos passam a funcionar de verdade.
 *
 * O mimeType vem do WebSocket (`startsWith('image/')` deixa passar image/svg+xml), então
 * o SVG é higienizado aqui antes de gravar. Falha (inclusive SVG inválido) não derruba a
 * mensagem: o anexo segue só com o base64, sem `url`. Muta `attachments` (preenche `url`).
 */
export async function uploadChatAttachments(attachments: ChatAttachment[], brandSlug: string): Promise<void> {
  await Promise.all(attachments.map(async (a) => {
    if (!a.dataBase64) return;
    try {
      const buffer = Buffer.from(a.dataBase64, 'base64');
      if (isTextLikeAttachment(a) && !a.textContent && a.dataBase64.length <= MAX_INLINE_TEXT_CHARS) {
        a.textContent = buffer.toString('utf8');
      }
      const prepared = await prepareStorableFile({ buffer, fileName: a.name, mimeType: a.mimeType });
      a.url = await uploadFileToR2(prepared.buffer, a.name, prepared.mimeType, `brands/${brandSlug}/chat-attachments`);
    } catch (err) {
      logger.warn('Falha ao subir anexo do chat pro R2 — segue só com o base64 (sem URL pra geração)', { error: (err as Error).message });
    }
  }));
}
