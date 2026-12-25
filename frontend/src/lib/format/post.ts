/** `format` é o `content.format` da peça: o e-book A4 tem o tipo de apresentação no banco. */
export function formatPostType(type: string, format?: unknown): string {
  if (format === 'ebook') return 'E-book A4';
  switch (type) {
    case 'CAROUSEL':
      return 'Carrossel';
    case 'PRESENTATION':
      return 'Apresentação';
    case 'SINGLE_IMAGE':
      return 'Post Único';
    default:
      return type;
  }
}

export function formatChatTimestamp(ts: number): string {
  try {
    return new Date(ts).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function formatAttachmentLabel(att: { name?: string; mimeType?: string }): string {
  const mime = (att.mimeType || '').toLowerCase();
  const isPdf = mime.includes('pdf') || (att.name || '').toLowerCase().endsWith('.pdf');
  return isPdf ? `📄 ${att.name || 'documento.pdf'}` : `🖼️ ${att.name || 'imagem'}`;
}
