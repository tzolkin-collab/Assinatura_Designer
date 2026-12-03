// Dimensões do canvas por formato. Antes viviam dentro do pipeline; o conector MCP precisa delas sem
// importar o pipeline inteiro (Gemini, filas, Puppeteer).

export type DesignFormat = 'presentation' | 'carousel' | 'single' | 'story' | 'reel' | 'ebook';

/**
 * E-book / material A4 (briefing da Gabriela, §7.3): página A4 vertical, 210 x 297 mm.
 * 1240 x 1754 px é A4 a 150 dpi: largura próxima da dos outros formatos, para o raster e o
 * editor trabalharem na mesma ordem de grandeza, e proporção exata para o PDF sair em A4.
 */
export const EBOOK_A4_CANVAS = { width: 1240, height: 1754 } as const;
export const A4_MM = { width: 210, height: 297 } as const;

// Antes todo Design nascia 1080x1080 fixo — Stories/Reels/Pins pedem retrato e nunca havia como pedir
// isso. Apresentação continua sempre 16:9 (aspectRatio é ignorado pra ela). Dimensões em múltiplos de
// 1080 pra manter a resolução consistente com o que o resto do pipeline (raster, export) já espera.
export const CAROUSEL_DIMENSIONS: Record<string, { width: number; height: number }> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '3:4': { width: 1080, height: 1440 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

/**
 * Zonas seguras oficiais de criativos para Instagram (em pixels na resolução base 1080).
 * Usadas no prompt do artista e nos overlays de pré-visualização mobile do Editor/Fábrica.
 */
export const INSTAGRAM_SAFE_ZONES = {
  story: { width: 1080, height: 1920, top: 250, bottom: 340, left: 64, right: 64 },
  reel: { width: 1080, height: 1920, top: 250, bottom: 380, left: 64, right: 160 },
  feed4x5: { width: 1080, height: 1350, gridCropTop: 135, gridCropBottom: 135, safeMargin: 64 },
} as const;

export function resolveCanvasSize(
  format: DesignFormat,
  aspectRatio?: string,
): { width: number; height: number } {
  if (format === 'presentation') return { width: 1920, height: 1080 };
  // A4 é A4: a proporção não é escolha de quem pede.
  if (format === 'ebook') return { ...EBOOK_A4_CANVAS };
  const defaultRatio =
    format === 'story' || format === 'reel'
      ? '9:16'
      : format === 'single'
        ? '4:5'
        : '1:1';
  const ratioKey = aspectRatio ?? defaultRatio;
  return CAROUSEL_DIMENSIONS[ratioKey] ?? CAROUSEL_DIMENSIONS[defaultRatio]!;
}

export function resolvePostType(format: DesignFormat): 'PRESENTATION' | 'SINGLE_IMAGE' | 'CAROUSEL' {
  // O e-book é um documento de várias páginas, como a apresentação: mesmo tipo no banco (sem
  // migration). O que o distingue é `content.format === 'ebook'` e o canvas A4.
  if (format === 'presentation' || format === 'ebook') return 'PRESENTATION';
  if (format === 'single') return 'SINGLE_IMAGE';
  return 'CAROUSEL';
}

export function isInstagramFormat(format: DesignFormat): boolean {
  return format !== 'presentation' && format !== 'ebook';
}

/** Tela (movimento, zonas seguras de rede social) ou papel (leitura, impressão)? */
export function isPrintFormat(format: unknown): boolean {
  return format === 'ebook';
}
