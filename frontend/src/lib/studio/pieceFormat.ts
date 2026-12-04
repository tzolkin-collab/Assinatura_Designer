// Formato da peça no vocabulário do servidor, a partir do preset marcado na barra de formatos.
// Serve para a janela de ativação da IA recomendar o modelo da arte antes de existir um roteiro:
// depois que o roteiro existe, o servidor lê o formato e a contagem de slides da própria conversa.

const FORMAT_BY_PRESET: Record<string, string> = {
  'presentation-16x9': 'presentation',
  'ebook-a4': 'ebook',
  'ig-single-4x5': 'single',
  'ig-single-1x1': 'single',
  'ig-carousel-4x5': 'carousel',
  'ig-carousel-1x1': 'carousel',
  'ig-story-9x16': 'story',
  'ig-reel-9x16': 'reel',
};

/** 'auto' (Livre) e qualquer preset desconhecido não dizem o formato: null. */
export function designFormatForPreset(presetId: string): string | null {
  return FORMAT_BY_PRESET[presetId] ?? null;
}

/**
 * O formato para ir junto da mensagem, quando a barra está dizendo algum. Sem formato o campo
 * não vai: o servidor guarda o último declarado da conversa, e mandar `null` apagaria o que a
 * primeira mensagem já contou — justamente o que esta volta existe para lembrar.
 */
export function formatOf(format?: string | null): { format?: string } {
  return format ? { format } : {};
}
