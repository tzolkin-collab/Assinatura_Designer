import { config } from '../../config.js';
import { getGeminiClient } from '../../ai/geminiClient.js';
import { stripCodeFences } from '../../infra/jsonHelper.js';
import { generateWithRetry } from '../../ai/geminiRetry.js';
import { logger } from '../../infra/logger.js';
import type { DesignFormat } from '../../design/canvasSize.js';
import { capBrief } from '../../design/briefScreens.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface SlideSkeletonItem {
  title: string;
  goal: string;
  layout_type: string;
  order: number;
  /** Copy OFICIAL do slide (verbatim, extraída da copy fornecida pelo usuário).
   *  Presente apenas no modo roteirista — quando existe, o gerador NÃO inventa
   *  conteúdo: usa este texto. */
  copy?: string;
  /** Descrição do que a imagem/ilustração deste slide precisa mostrar — só
   *  quando o layout se beneficia de uma imagem real (não gradiente/forma).
   *  Resolvida depois por `lib/imageResolver.ts` (reaproveita asset da
   *  biblioteca ou gera um novo) antes do artista escrever o HTML. */
  imageHint?: string;
  /** Preenchidos pelo imageResolver — não vêm do planner. */
  imageUrl?: string;
  svgMarkup?: string;
}

// Teto de sanidade da copy injetada nos prompts do planner (~15-20K tokens).
const MAX_SOURCE_COPY_CHARS = 60_000;

/** Shape decorativo proposto pelo modelo. Campos opcionais: vêm de JSON do LLM,
 *  sem garantia de schema — quem consome trata a ausência. */
export interface DecorativeShape {
  type?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  color?: string;
  opacity?: number;
  rotation?: number;
  zIndex?: number;
  [key: string]: unknown;
}

export interface SlidePlan {
  index: number;
  templateId: string;
  purpose: string;
  keyMessage: string;
  imageHint?: string;       // descrição visual para o Image Agent
  decorativeShapes?: DecorativeShape[]; // shapes CSS/SVG gerados pela IA
}

export interface PlannerOutput {
  reasoning?: string;
  objective: string;
  narrativeArc: string;
  visualDirection: string;
  toneAndVoice: string;
  format: DesignFormat;
  dimensions: { width: number; height: number };
  colors: string[];
  fonts: string[];
  slides: SlidePlan[];
  qualityCriteria: string[];
}

// ── Planner (Manager) ──────────────────────────────────────────────────────────

// Teto de sanidade para o número de slides (evita abuso/custo descontrolado).
export const MAX_SLIDES = 300;
// Acima disso, planejamos em pedaços — um único call de flash trunca o JSON de
// dezenas/centenas de itens (maxOutputTokens). Cada chunk mantém a continuidade
// do arco recebendo os títulos já planejados.
const PLAN_CHUNK = 20;

function parseSkeletonArray(raw: string): SlideSkeletonItem[] {
  const clean = stripCodeFences(raw ?? '[]');
  const parsed = JSON.parse(clean);
  return Array.isArray(parsed) ? (parsed as SlideSkeletonItem[]) : [];
}

// Garante os "bookends" estruturais que os prompts prometem: primeiro slide é
// capa, último é encerramento — independente do que o modelo devolveu.
// Para peça única (1 item), mantém o item como capa/peça principal sem forçar closing.
function enforceBookends(items: SlideSkeletonItem[]): SlideSkeletonItem[] {
  if (items.length === 0) return items;
  items[0] = { ...items[0]!, layout_type: 'title-hero' };
  const last = items.length - 1;
  if (last > 0) items[last] = { ...items[last]!, layout_type: 'closing' };
  return items;
}

function coerceItem(item: Partial<SlideSkeletonItem>, order: number, isFirst: boolean, isLast: boolean): SlideSkeletonItem {
  return {
    title: typeof item?.title === 'string' && item.title.trim() ? item.title : `Slide ${order}`,
    goal: typeof item?.goal === 'string' && item.goal.trim() ? item.goal : 'Apresentar conteúdo de marca',
    layout_type: typeof item?.layout_type === 'string' && item.layout_type.trim()
      ? item.layout_type
      : (isFirst ? 'title-hero' : isLast ? 'closing' : 'content-split'),
    order,
    ...(typeof item?.copy === 'string' && item.copy.trim() ? { copy: item.copy.trim() } : {}),
    ...(typeof item?.imageHint === 'string' && item.imageHint.trim() ? { imageHint: item.imageHint.trim() } : {}),
  };
}

// Bloco de instruções do modo ROTEIRISTA: com copy oficial em mãos, o planner
// distribui o texto REAL pelos slides em vez de inventar goals genéricos.
function buildCopyBlock(sourceCopy: string | undefined): { schemaExtra: string; rules: string; copySection: string } {
  if (!sourceCopy?.trim()) return { schemaExtra: '', rules: '', copySection: '' };
  const copy = sourceCopy.slice(0, MAX_SOURCE_COPY_CHARS);
  return {
    schemaExtra: `
  copy: string;        // trecho VERBATIM da copy oficial que pertence a este slide`,
    rules: `
- MODO ROTEIRISTA: o usuário forneceu a COPY OFICIAL abaixo. Sua tarefa é DISTRIBUIR esse texto pelos slides, na ordem, sem pular nem repetir trechos.
- O campo "copy" de cada slide recebe o trecho VERBATIM (pode ajustar quebras de linha, nunca reescrever).
- NÃO invente conteúdo que não esteja na copy. Título pode ser extraído/derivado do trecho.
- Slides de capa e encerramento podem ter copy curta (título/CTA extraídos da copy).`,
    copySection: `\n## COPY OFICIAL (distribua pelos slides):\n${copy}\n`,
  };
}

export async function runPlanner(params: {
  brief: string;
  brandContext: string;
  format: DesignFormat;
  // Contagem alvo explícita (ex.: extraída do brief). Sem ela, o modelo escolhe
  // dentro da faixa heurística (comportamento antigo).
  targetSlideCount?: number;
  /** Copy oficial fornecida pelo usuário (modo roteirista): o planner distribui
   *  este texto verbatim pelos slides em vez de inventar conteúdo. */
  sourceCopy?: string;
}): Promise<SlideSkeletonItem[]> {
  const effectiveTarget = params.format === 'single' ? 1 : params.targetSlideCount;
  const target = effectiveTarget
    ? Math.max(1, Math.min(MAX_SLIDES, Math.floor(effectiveTarget)))
    : undefined;

  // Decks grandes: planeja em chunks para não truncar o JSON.
  if (target && target > PLAN_CHUNK) {
    return runPlannerChunked(params, target);
  }

  const defaultRangeRule =
    params.format === 'single'
      ? 'Gere EXATAMENTE 1 arte única (order = 1).'
      : params.format === 'story'
        ? 'Para Story do Instagram, planeje de 3 a 5 telas verticais rápidas e diretas.'
        : params.format === 'reel'
          ? 'Para Reels animado do Instagram, planeje de 4 a 6 cenas curtas e dinâmicas.'
          : params.format === 'carousel'
            ? 'Para carrossel do Instagram, planeje de 5 a 7 lâminas (capa gancho, desenvolvimento e CTA final).'
            : params.format === 'ebook'
              ? 'Para e-book / material A4, planeje de 6 a 12 PÁGINAS de publicação editorial: capa, abertura de seção, páginas de conteúdo, citações/destaques, exercícios ou tabelas quando o conteúdo pedir, e fechamento. Cada item do array é uma página A4 vertical, e uma página comporta mais texto que um slide.'
              : 'Para apresentações, planeje de 6 a 10 slides.';

  const countRule = target
    ? `Gere EXATAMENTE ${target} slides (order de 1 a ${target}).`
    : params.sourceCopy?.trim()
    ? `Escolha a quantidade de slides que a COPY pedir naturalmente (sem espremer nem esticar), até ${PLAN_CHUNK}.`
    : defaultRangeRule;

  const copyBlock = buildCopyBlock(params.sourceCopy);

  const prompt = `Você é o Agente Manager (Gerente Planejador) de um sistema de design de apresentações com IA.
Sua tarefa é planejar a estrutura lógica (esqueleto) de uma apresentação/carrossel do tipo "${params.format}" baseando-se no briefing e no contexto da marca fornecidos.

Retorne estritamente um array JSON de slides seguindo exatamente este schema:
Array<{
  title: string;       // título sugerido/tema do slide
  goal: string;        // objetivo de conteúdo do slide (o que o slide deve transmitir de forma textual)
  layout_type: string; // sugestão de layout (ex: title-hero, content-split, metrics, quote, closing${params.format === 'ebook' ? '; em e-book: cover, section-opener, content-page, pull-quote, exercise, table, closing' : ''})
  order: number;       // índice sequencial do slide, começando do 1
  imageHint?: string;  // SÓ quando o layout pede uma imagem/foto/ilustração real (não gradiente/forma geométrica): descreva o que ela deve mostrar${copyBlock.schemaExtra}
}>

Regras Importantes:
1. O primeiro slide (order = 1) deve ser sempre uma capa (ex: title-hero).
2. O último slide deve ser sempre um encerramento ou chamada de ação (ex: closing).
3. Distribua os tipos de slides (layout_type) para criar um ritmo visual dinâmico.
4. ${countRule}
5. imageHint: preencha quando uma imagem/foto/ilustração AGREGAR ao slide (produto, pessoa, cenário, dados visuais, ícone complexo, equipe, depoimento). Descreva o CONTEÚDO visual, não o estilo. Equilíbrio de mercado: cerca de 30-50% dos slides devem ter imageHint — NEM todo slide precisa de imagem, MAS não force tipografia-only quando uma foto tornaria o slide mais impactante. Slides de métricas, citações e listas funcionam melhor sem imagem.
6. Retorne APENAS o array JSON limpo, sem marcações de código markdown (como \`\`\`json).
7. DADOS E MÉTRICAS: Se o briefing incluir números, use-os com fidelidade absoluta. Se NÃO incluir, use linguagem qualitativa persuasiva e forte (ex: "referência no setor", "crescimento expressivo", "índice de satisfação acima da média"). NUNCA insira marcadores como '[Inserir % real]' — o texto do slide deve ser pronto para publicação, sem buracos. Se houver métricas pesquisadas na seção de contexto da marca, USE-AS com citação.${copyBlock.rules}

## Briefing do usuário:
${params.brief}

## Contexto da marca:
${params.brandContext}
${copyBlock.copySection}
## Sua resposta (array JSON puro):`;

  const response = await generateWithRetry(getGeminiClient(), {
    model: config.models.fast,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: 16384 },
  }, config.models.fast);

  const items = parseSkeletonArray(response.text ?? '[]');

  // Se pediram uma contagem exata, normaliza (o modelo às vezes erra por 1-2).
  if (target) return enforceBookends(normalizeToCount(items, target));
  return enforceBookends(items.map((it, i) => coerceItem(it, i + 1, i === 0, i === items.length - 1)));
}

// Garante exatamente `target` itens: apara excesso e completa faltantes.
function normalizeToCount(items: SlideSkeletonItem[], target: number): SlideSkeletonItem[] {
  const out: SlideSkeletonItem[] = [];
  for (let i = 0; i < target; i++) {
    out.push(coerceItem(items[i] ?? {}, i + 1, i === 0, i === target - 1));
  }
  return out;
}

// ── Planejamento em chunks (decks grandes) ──────────────────────────────────────
async function runPlannerChunked(
  params: { brief: string; brandContext: string; format: DesignFormat; sourceCopy?: string },
  target: number,
): Promise<SlideSkeletonItem[]> {
  const items: SlideSkeletonItem[] = [];
  const copyBlock = buildCopyBlock(params.sourceCopy);

  for (let start = 0; start < target; start += PLAN_CHUNK) {
    const end = Math.min(start + PLAN_CHUNK, target);
    // Janela de continuidade: últimos títulos já planejados. No modo roteirista,
    // inclui também o FIM da última copy distribuída — é o que permite ao chunk
    // seguinte retomar a copy do ponto exato, sem pular nem repetir trechos.
    const priorTitles = items.slice(-24).map((it) => `${it.order}. ${it.title}`).join('\n');
    const lastCopy = copyBlock.copySection ? (items[items.length - 1]?.copy ?? '') : '';
    const copyCursor = lastCopy
      ? `\n## Último trecho de copy já distribuído (continue a partir do que vem DEPOIS dele):\n"...${lastCopy.slice(-400)}"`
      : '';

    const prompt = `Você é o Agente Manager planejando uma apresentação GRANDE de ${target} slides no total (tipo "${params.format}").
Gere APENAS os slides de ${start + 1} a ${end} (${end - start} itens), continuando o arco narrativo de forma coesa e sem repetir o que já foi planejado.

Schema de cada item (array JSON puro, sem markdown):
{ "title": string, "goal": string, "layout_type": string, "order": number, "imageHint"?: string${copyBlock.schemaExtra ? ', "copy": string' : ''} }

Regras:
1. order deve ir de ${start + 1} a ${end}, em sequência.
${start === 0 ? '2. O slide 1 é a capa (title-hero).' : '2. NÃO é o início — dê continuidade ao que já existe.'}
${end === target ? `3. O slide ${target} é o encerramento/CTA (closing).` : '3. NÃO é o final — deixe gancho para os próximos.'}
4. Varie os layout_type para ritmo visual.
5. imageHint é opcional e raro — só quando uma imagem/foto/ilustração real agregar ao slide (produto, pessoa, cenário). A maioria deve usar tipografia/gradiente/forma.
6. Retorne SÓ o array JSON dos ${end - start} itens.${copyBlock.rules}

## Briefing do usuário:
${capBrief(params.brief)}

## Contexto da marca:
${params.brandContext.slice(0, 1500)}
${priorTitles ? `\n## Slides já planejados (continue a partir daqui):\n${priorTitles}` : ''}${copyCursor}
${copyBlock.copySection}
## Sua resposta (array JSON dos slides ${start + 1} a ${end}):`;

    let chunk: SlideSkeletonItem[] = [];
    try {
      const response = await generateWithRetry(getGeminiClient(), {
        model: config.models.fast,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: { responseMimeType: 'application/json', temperature: 0.4, maxOutputTokens: 8192 },
      }, config.models.fast);
      chunk = parseSkeletonArray(response.text ?? '[]');
    } catch (err) {
      logger.error('[Planner] chunk falhou, preenchendo com fallback', {
        range: `${start + 1}-${end}`,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    for (let k = 0; k < end - start; k++) {
      const order = start + k + 1;
      items.push(coerceItem(chunk[k] ?? {}, order, order === 1, order === target));
    }
  }

  return enforceBookends(items.slice(0, target));
}
