import sharp from 'sharp';
import prisma from '../infra/prisma.js';
import { logger } from '../infra/logger.js';
import { r2KeyFromUrl } from '../infra/r2.js';
import { AI_GENERATED_SOURCE } from './providedAssets.js';
import { REFERENCE_ASSET_TAGS } from './referenceTags.js';

/**
 * Referências visuais da biblioteca para o agente EXTERNO (conector MCP).
 *
 * O artista interno já recebia o manual visual e o moodboard como imagem (styleReferences). O agente que
 * chega pelo conector não recebia nada: lia as regras em texto e desenhava sem ver a linguagem das peças
 * que a pessoa já aprovou. Aqui o brief passa a listar esses arquivos e a mostrar os primeiros.
 */
export type ReferenceKind = (typeof REFERENCE_ASSET_TAGS)[number];

export interface LibraryReference {
  name: string;
  url: string;
  kind: ReferenceKind;
}

/** O que a pessoa lê em cada tipo. */
export const REFERENCE_KIND_LABEL: Record<ReferenceKind, string> = {
  'visual-manual': 'manual visual',
  moodboard: 'peça de referência',
  'palette-reference': 'referência de paleta',
  'font-reference': 'referência de fonte',
};

/** Ordem de importância: o manual manda, depois as peças, depois paleta e fonte. */
const KIND_ORDER: ReferenceKind[] = ['visual-manual', 'moodboard', 'palette-reference', 'font-reference'];

export const REFERENCE_RULE =
  'Referências são para VER, não para usar: siga a linguagem visual delas (composição, hierarquia, respiro, ' +
  'uso da cor e da tipografia). Não copie o texto que aparece nelas, não as coloque num slide como imagem e ' +
  'não as passe para set_slide_photo. Quando uma referência contradiz as regras do brief, as regras vencem.';

export function isReferenceAsset(tags: readonly string[] | null | undefined): boolean {
  return (tags ?? []).some((t) => (REFERENCE_ASSET_TAGS as readonly string[]).includes(t));
}

export async function listLibraryReferences(libraryBrandIds: string[], limit: number): Promise<LibraryReference[]> {
  if (libraryBrandIds.length === 0 || limit <= 0) return [];
  try {
    const rows = await prisma.asset.findMany({
      where: {
        brandId: { in: libraryBrandIds },
        tags: { hasSome: [...REFERENCE_ASSET_TAGS] },
        fileType: { startsWith: 'image/' },
        NOT: { source: AI_GENERATED_SOURCE },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      select: { name: true, url: true, tags: true },
    });
    const withKind = (rows ?? []).map((r) => ({
      name: r.name,
      url: r.url,
      kind: KIND_ORDER.find((k) => r.tags.includes(k)) ?? 'moodboard',
    }));
    // Ordenação estável: dentro de cada tipo fica o mais recente primeiro, como veio do banco.
    return withKind.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  } catch (err) {
    logger.warn('Não foi possível listar as referências da biblioteca: o brief segue sem elas', {
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

/** Largura da imagem que o agente vê: dá para ler a composição sem gastar o contexto dele. */
const VIEW_WIDTH = 768;
const MAX_SOURCE_BYTES = 10 * 1024 * 1024;

/**
 * Baixa e reduz as primeiras referências para irem como imagem na resposta. Só arquivos do nosso próprio
 * armazenamento viram fetch do servidor; o que falhar é pulado (a lista em texto continua valendo).
 */
export async function loadReferenceImages(
  refs: LibraryReference[],
  max: number,
): Promise<Array<{ ref: LibraryReference; data: string; mimeType: 'image/jpeg' }>> {
  const out: Array<{ ref: LibraryReference; data: string; mimeType: 'image/jpeg' }> = [];
  for (const ref of refs) {
    if (out.length >= max) break;
    if (!r2KeyFromUrl(ref.url)) continue;
    try {
      const response = await fetch(ref.url, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) continue;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length === 0 || bytes.length > MAX_SOURCE_BYTES) continue;
      const view = await sharp(bytes)
        .resize({ width: VIEW_WIDTH, withoutEnlargement: true })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 80 })
        .toBuffer();
      out.push({ ref, data: view.toString('base64'), mimeType: 'image/jpeg' });
    } catch (err) {
      logger.warn('Referência não pôde ser carregada como imagem', {
        name: ref.name,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return out;
}
