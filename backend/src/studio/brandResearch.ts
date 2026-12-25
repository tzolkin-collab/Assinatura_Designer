import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { getGeminiClient } from '../ai/geminiClient.js';
import { generateWithRetry } from '../ai/geminiRetry.js';
import { redis } from '../infra/redis.js';

export interface VisualRef {
  id: string;
  title: string;
  style: string;
  palette: string[];
  relevance: string;
}

const RESEARCH_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

export async function researchBrand(
  brandName: string,
  brief: string,
  brandCtx: string,
  brandSlug?: string,
): Promise<{ summary: string; refs: VisualRef[] }> {
  const brandKey = (brandSlug || brandName).toLowerCase().trim().replace(/[^a-z0-9-_]+/g, '-');
  const briefHash = createHash('sha256').update(brief.trim().slice(0, 300)).digest('hex').slice(0, 16);
  const cacheKey = `brand:research:${brandKey}:${briefHash}`;

  try {
    const cachedRaw = await redis.get(cacheKey);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw) as { summary?: unknown; refs?: unknown };
      if (typeof parsed.summary === 'string' && Array.isArray(parsed.refs)) {
        return { summary: parsed.summary, refs: parsed.refs as VisualRef[] };
      }
    }
  } catch {
    // Fail-open: cache indisponível não impede a pesquisa.
  }

  let researchSummary = '';

  try {
    const resp = await generateWithRetry(getGeminiClient(), {
      model: config.models.utility,
      contents: `Pesquise agora a identidade visual da marca "${brandName}" e o contexto visual para: "${brief.slice(0, 200)}".

Colete especificamente:
1. Estética real do Instagram/site da marca "${brandName}": cores dominantes, tipografia, composição dos posts, mood geral
2. Marcas do mesmo nicho que se posicionam visualmente bem (cite exemplos reais com descrição do que funciona)
3. Tendências visuais 2024-2025 para este segmento (composição, paletas em alta, elementos decorativos)

Responda em português. Seja específico — cite nomes reais, hexes de cores quando identificar, descreva composições.`,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });
    researchSummary = resp.text ?? '';
  } catch {
    researchSummary = '';
  }

  const structurePrompt = `Você é um diretor de arte. Crie 3 referências visuais concretas para guiar este design.

${researchSummary ? `Pesquisa web coletada:\n${researchSummary.slice(0, 1800)}\n\n` : ''}Briefing: "${brief.slice(0, 300)}"
Contexto da marca: ${brandCtx.slice(0, 400)}

REGRA: use referências REAIS da pesquisa quando disponíveis. Não invente marcas ou estilos genéricos.
Descreva composição (assimétrica, centrada, split, full-bleed), tipografia (serif pesada, sans-light, etc.), paleta real.

Retorne APENAS JSON:
{
  "references": [
    {
      "id": "r1",
      "title": "Nome específico",
      "style": "Composição precisa + tipografia + elementos decorativos + ritmo visual",
      "palette": ["#HEX1", "#HEX2", "#HEX3"],
      "relevance": "Por que serve este projeto especificamente"
    }
  ]
}`;

  try {
    const resp = await generateWithRetry(getGeminiClient(), {
      model: config.models.utility,
      contents: structurePrompt,
      config: { responseMimeType: 'application/json' },
    });
    const raw = JSON.parse(resp.text ?? '{"references":[]}') as { references?: VisualRef[] };
    const result = { summary: researchSummary, refs: raw.references ?? [] };
    if (result.summary || result.refs.length > 0) {
      await redis.set(cacheKey, JSON.stringify(result), 'EX', RESEARCH_CACHE_TTL_SECONDS).catch(() => {});
    }
    return result;
  } catch {
    const fallback = { summary: researchSummary, refs: [] };
    if (fallback.summary) {
      await redis.set(cacheKey, JSON.stringify(fallback), 'EX', RESEARCH_CACHE_TTL_SECONDS).catch(() => {});
    }
    return fallback;
  }
}
