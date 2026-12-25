import { buildBrandContextSummary, type ResolvedBrandContext } from '../brand/brandContext.js';
import { resolveFontRefs } from '../brand/customFonts.js';
import {
  buildPipelineBrainContext,
  isBrainOnWithoutProfile,
  isGlobalBrainEnabled,
  loadBrainLayersStrict,
} from '../designerBrain/index.js';
import { logger } from '../infra/logger.js';
import { PHOTO_SLOT_RULE } from './htmlDesign.js';
import type { DesignFormat } from './canvasSize.js';

/**
 * O que a edição de UM slide por IA (botão "Editar com IA" do editor) precisa saber da marca.
 *
 * Antes a rota mandava só o cadastro antigo (diretrizes e instruções do agente). A geração da peça já
 * usava o Cérebro em camadas e as fontes próprias; a edição não, então um ajuste pedido no editor
 * podia desfazer o que a geração respeitou: trocar a fonte da marca por uma genérica, reescrever o
 * texto aprovado ou apagar o espaço de foto. Aqui a edição passa a receber as mesmas regras.
 */
export interface SlideEditBrandInput {
  /** Famílias com arquivo próprio na biblioteca: o modelo as usa pelo nome. */
  ownFonts: string[];
  /** Com o Cérebro ligado, as camadas dele; sem ele, as instruções do agente do cadastro. */
  agentPrompt?: string;
  /** Só sem o Cérebro: com ele, as diretrizes já estão nas camadas. */
  guidelines?: string;
}

/** A edição mexe num slide pronto: vale a regra do texto e a do espaço de foto, que o Cérebro da geração aplica por outro caminho. */
const EDIT_RULES = `REGRAS DESTA EDIÇÃO (valem acima do seu gosto):
- O texto que já está no slide é o texto APROVADO. Não troque, resuma, acrescente nem omita palavra, a não ser que a instrução peça exatamente isso.
- Nunca gere pessoa, rosto ou foto. Não troque a foto que está no slide por outra URL.
- Preserve os atributos data-photo-slot, data-editable e data-role dos elementos que você mantiver.

${PHOTO_SLOT_RULE}`;

export async function resolveSlideEditBrand(
  brand: ResolvedBrandContext,
  format: DesignFormat,
): Promise<SlideEditBrandInput> {
  const legacy: SlideEditBrandInput = {
    ownFonts: [],
    agentPrompt: brand.agentPrompt ?? undefined,
    guidelines: brand.guidelines ?? undefined,
  };

  let layers: Awaited<ReturnType<typeof loadBrainLayersStrict>>;
  try {
    layers = await loadBrainLayersStrict(brand.slug);
  } catch (error) {
    // Na geração, falha de leitura da ficha para tudo. Aqui a pessoa pediu um ajuste pontual num slide
    // que já existe: segue com o cadastro e deixa registrado, em vez de recusar a edição.
    logger.warn('Edição de slide sem a ficha do projeto: falha de leitura', {
      brandSlug: brand.slug,
      error: error instanceof Error ? error.message : String(error),
    });
    return legacy;
  }

  const profile = layers?.projectProfile ?? null;
  const fontRefs = profile ? await resolveFontRefs(profile.typography ?? [], brand.libraryBrandIds).catch(() => []) : [];
  const ownFonts = [...new Set(fontRefs.map((r) => r.family))];

  const brainOn = layers !== null || isBrainOnWithoutProfile(brand.slug);
  if (!brainOn) return { ...legacy, ownFonts };

  try {
    const brain = buildPipelineBrainContext({
      brand,
      profile,
      projectName: layers?.projectName,
      collab: layers?.collab,
      fallbackMemory: isGlobalBrainEnabled() ? buildBrandContextSummary(brand) : undefined,
      format,
    });
    return { ownFonts, agentPrompt: `${brain.brandContext}\n\n${EDIT_RULES}` };
  } catch (error) {
    logger.warn('Edição de slide sem o Cérebro: configuração incompleta', {
      brandSlug: brand.slug,
      error: error instanceof Error ? error.message : String(error),
    });
    return { ...legacy, ownFonts };
  }
}
