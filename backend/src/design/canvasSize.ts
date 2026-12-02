// Dimensões do canvas por formato. Antes viviam dentro do pipeline; o conector MCP precisa delas sem
// importar o pipeline inteiro (Gemini, filas, Puppeteer).

export type DesignFormat = 'presentation' | 'carousel' | 'single' | 'story' | 'reel';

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
  if (format === 'presentation') return 'PRESENTATION';
  if (format === 'single') return 'SINGLE_IMAGE';
  return 'CAROUSEL';
}

export function isInstagramFormat(format: DesignFormat): boolean {
  return format !== 'presentation';
}
