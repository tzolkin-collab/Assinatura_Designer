import { config } from '../../config.js';
import { getGeminiClient } from '../../ai/geminiClient.js';
import { generateWithRetry } from '../../ai/geminiRetry.js';
import { extractJsonObject } from '../../infra/jsonHelper.js';
import { renderHtmlToBase64 } from '../../export/htmlRaster.js';
import { buildSlideDocument, type HtmlDesignContent } from '../../design/htmlDesign.js';
import { logger } from '../../infra/logger.js';
import { parseFontRefs, toDataUriFaces } from '../../brand/customFonts.js';

// Modelo do crítico visual: por padrão o mesmo cérebro de design (multimodal).
const VISION_MODEL = config.models.artist;

export interface ReviewDeviation {
  type: 'content' | 'visual' | 'brand' | 'overflow' | 'missing-zone';
  severity: 'minor' | 'major' | 'critical';
  slideIndex: number;
  description: string;
  fix: string;
}

export interface ReviewResult {
  reasoning?: string;
  approved: boolean;
  score: number;
  deviations: ReviewDeviation[];
  feedback: string;
  correctionInstructions?: string;
  /** Ninguém viu a arte (render ou modelo falhou) e o veredito é o "aprova por segurança". */
  unavailable?: boolean;
}

// ── Núcleo da crítica visual: recebe PNGs já renderizados e o modelo os avalia ──
// `realIndexes`: posição REAL de cada imagem no deck quando a amostra é espaçada
// (sem isto o slideIndex das deviations apontaria para a posição na amostra —
// "conserta o slide 3" quando o problema está no 47).
async function critiqueRenderedSlides(images: string[], brandContext: string, objective: string, realIndexes?: number[]): Promise<ReviewResult> {
  if (images.length === 0) {
    return { approved: true, score: 70, deviations: [], feedback: 'Sem slides para revisar', correctionInstructions: undefined };
  }

  const prompt = `Você é um Diretor de Arte sênior revisando uma peça de social media premium.
Você está VENDO ${images.length} slides renderizados (imagens em anexo, na ordem). Cada imagem vem com um rótulo "Imagem P de ${images.length} · Slide N do deck": N é o número da tela na peça inteira (o mesmo das "telas" do briefing) e pode ser diferente de P, porque você pode estar vendo só uma amostra.

## Contexto da marca
${brandContext}

## Objetivo da peça
${objective}

## Sua tarefa
Critique com olhar de diretor de arte premiado. Avalie CADA slide e o conjunto:
1. Contraste e legibilidade — algum texto some no fundo? Hierarquia clara entre título/subtítulo/corpo?
2. Composição — respiro, alinhamento, equilíbrio. Parece "desenhado" ou parece template genérico?
3. Tipografia — tamanhos contrastantes, consistência entre slides, no máximo 2 famílias.
4. Cor — coerente com a marca, ousada quando cabe, sem "lavar" a peça.
5. Imagens — bem usadas, sem texto embutido, com foco adequado.
6. Consistência entre slides — mesma linguagem visual, ritmo de variação.
7. Sinais de "AI slop" — gradientes roxos clichê, layout previsível, falta de caráter.

Seja exigente: a régua é "um designer humano postaria isso sem retrabalho?".

Responda APENAS com JSON:
{
  "reasoning": "sua análise visual, slide a slide e do conjunto",
  "approved": boolean,
  "score": number (0-100),
  "deviations": [
    { "type": "content|visual|brand|overflow|missing-zone", "severity": "minor|major|critical", "slideNumber": number (o N do rótulo "Slide N do deck" da imagem com o problema), "imagePosition": number (o P do rótulo, de 1 a ${images.length}), "description": "o que está errado VISUALMENTE", "fix": "instrução concreta de correção" }
  ],
  "feedback": "mensagem curta para o usuário",
  "correctionInstructions": "instrução consolidada para regenerar (só se não aprovado)"
}`;

  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [{ text: prompt }];
  images.forEach((b64, i) => {
    const real = realIndexes?.[i] ?? i;
    parts.push({ text: `--- Imagem ${i + 1} de ${images.length} · Slide ${real + 1} do deck ---` });
    parts.push({ inlineData: { mimeType: 'image/png', data: b64 } });
  });

  try {
    const response = await generateWithRetry(
      getGeminiClient(),
      {
        model: VISION_MODEL,
        contents: [{ role: 'user', parts }],
        config: {
          responseMimeType: 'application/json',
          ...(config.geminiThinkingBudget >= 0 ? { thinkingConfig: { thinkingBudget: config.geminiThinkingBudget } } : {}),
        },
      },
      VISION_MODEL,
    );
    const raw = response.text ?? '{}';
    // Gemini 3.x às vezes anexa texto após o JSON; extractJsonObject é robusto a isso.
    const result = extractJsonObject(raw) as ReviewResult;
    return {
      reasoning: result.reasoning,
      approved: result.approved ?? true,
      score: typeof result.score === 'number' ? result.score : 70,
      deviations: resolveDeviationSlides(
        Array.isArray(result.deviations) ? (result.deviations as RawReviewDeviation[]) : [],
        realIndexes ?? images.map((_, i) => i),
      ),
      feedback: result.feedback ?? 'Revisão concluída',
      correctionInstructions: result.correctionInstructions,
    };
  } catch (err) {
    logger.error('Revisão visual falhou; aprovando por segurança', { error: (err as Error).message });
    return { approved: true, score: 70, deviations: [], feedback: 'Revisão visual parcial', correctionInstructions: undefined, unavailable: true };
  }
}

// ── Crítico do caminho HTML: render fiel (chromium) -> visão ────────────────────
export async function runHtmlReviewer(
  content: HtmlDesignContent,
  brandContext: string,
  objective: string,
  options: { mustSee?: number[] } = {},
): Promise<ReviewResult> {
  // Amostra ESPALHADA pelo deck (capa, encerramento e o meio distribuído) —
  // antes era slice(0, 8): num deck de 200, 96% dos slides nunca eram vistos
  // e o slide 150 quebrado passava reto pelo QA. `mustSee` entra além da amostra:
  // na segunda revisão, os slides que acabaram de ser corrigidos precisam ser vistos.
  const indexes = withMustSee(sampleSlideIndexes(content.slides.length, config.reviewerSampleSize), options.mustSee, content.slides.length);

  // O erro de UM slide não pode desligar o QA do deck. Antes era um
  // `Promise.all` cru: o chromium falhando em renderizar uma única lâmina
  // rejeitava a amostra inteira, caía no catch e a função retornava
  // `approved: true`. Ou seja, a etapa que existe para REPROVAR arte ruim se
  // desligava sozinha e carimbava aprovado — em silêncio, num produto cujo
  // problema é justamente qualidade.
  //
  // Agora cada render falha por conta própria e sai da amostra; o reviewer
  // critica o que sobrou. Aprovar por segurança fica reservado ao caso em que
  // NADA renderizou, que é o único em que realmente não há o que julgar.
  const ownFaces = await toDataUriFaces(parseFontRefs(content.fontFaces));
  const renderizados = await Promise.all(
    indexes.map(async (i) => {
      try {
        const img = await renderHtmlToBase64(
          buildSlideDocument(content.slides[i]!, content.fonts, content.width, content.height, ownFaces),
          { width: content.width, height: content.height, maxDim: 768 },
        );
        return { i, img };
      } catch (err) {
        logger.warn('Slide não renderizou para a revisão; segue sem ele na amostra', {
          slideIndex: i, error: (err as Error).message,
        });
        return null;
      }
    }),
  );

  const amostra = renderizados.filter((r): r is { i: number; img: string } => r !== null);

  if (amostra.length === 0) {
    logger.error('Nenhum slide renderizou para a revisão; aprovando por segurança', {
      tentados: indexes.length,
    });
    return { approved: true, score: 70, deviations: [], feedback: 'Revisão visual indisponível', correctionInstructions: undefined, unavailable: true };
  }

  if (amostra.length < indexes.length) {
    logger.warn('Revisão visual rodando com amostra parcial', {
      renderizados: amostra.length, tentados: indexes.length,
    });
  }

  return critiqueRenderedSlides(amostra.map((a) => a.img), brandContext, objective, amostra.map((a) => a.i));
}

/** Desvio como o modelo devolve: o slide pode vir por número do rótulo, por posição da imagem ou no formato antigo. */
export type RawReviewDeviation = Omit<ReviewDeviation, 'slideIndex'> & {
  slideIndex?: unknown;
  slideNumber?: unknown;
  imagePosition?: unknown;
};

const inteiro = (v: unknown): number | undefined => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) ? n : undefined;
};

/**
 * Traduz o slide de cada desvio para a posição REAL no deck (0-based).
 *
 * No teste real da Solace (05/12/2026), com 8 de 11 slides na amostra, a primeira revisão
 * devolveu a POSIÇÃO DA IMAGEM no lugar do número do rótulo: "Promessa e Oferta", a tela 5,
 * veio como índice 3. A rodada de correção aplicou 5 de 6 instruções no slide errado e a nota
 * caiu de 45 para 35. A segunda revisão, com a mesma amostra, usou o rótulo certo. Como o
 * modelo oscila, ele agora devolve as duas coisas (número do rótulo e posição da imagem) e a
 * decisão é feita aqui:
 * - as duas concordam → é esse slide;
 * - discordam e são o mesmo número → ele contou posições nas duas → vale a posição;
 * - discordam de outro jeito → vale o número do rótulo, se for um slide que ele viu.
 * O formato antigo (só `slideIndex`) é posição se algum índice cair fora dos slides vistos.
 */
export function resolveDeviationSlides(raw: ReadonlyArray<RawReviewDeviation>, realIndexes: ReadonlyArray<number>): ReviewDeviation[] {
  const vistos = new Set(realIndexes);
  const n = realIndexes.length;
  const legados = raw
    .filter((d) => inteiro(d.slideNumber) === undefined && inteiro(d.imagePosition) === undefined)
    .map((d) => inteiro(d.slideIndex))
    .filter((i): i is number => i !== undefined);
  const legadoEhPosicao = legados.some((i) => !vistos.has(i)) && legados.every((i) => i >= 0 && i < n);

  return raw.map((d) => {
    const { slideNumber, imagePosition, slideIndex: _bruto, ...resto } = d;
    const sn = inteiro(slideNumber);
    const ip = inteiro(imagePosition);
    const porPosicao = ip !== undefined && ip >= 1 && ip <= n ? realIndexes[ip - 1] : undefined;
    const porNumero = sn !== undefined && vistos.has(sn - 1) ? sn - 1 : undefined;
    let slide: number | undefined;
    if (porPosicao !== undefined && porNumero !== undefined) {
      slide = porPosicao === porNumero ? porNumero : sn === ip ? porPosicao : porNumero;
    } else if (porNumero !== undefined || porPosicao !== undefined) {
      slide = porNumero ?? porPosicao;
    } else {
      const legado = inteiro(d.slideIndex);
      slide = legado === undefined ? undefined : legadoEhPosicao ? realIndexes[legado] : legado;
    }
    return { ...resto, slideIndex: slide ?? -1 } as ReviewDeviation;
  });
}

/** Amostra + slides obrigatórios (válidos), sem repetição e em ordem. */
export function withMustSee(sample: number[], mustSee: number[] | undefined, total: number): number[] {
  const extra = (mustSee ?? []).filter((i) => Number.isInteger(i) && i >= 0 && i < total);
  return [...new Set([...sample, ...extra])].sort((a, b) => a - b);
}

/**
 * Escolhe QUAIS slides o crítico visual vai ver.
 *
 * Antes era `slice(0, 8)`: num deck de 200 slides o revisor via só os 8 primeiros
 * — 4% da arte, e sempre o mesmo começo. Um erro do slide 90 nunca era visto, e a
 * amostra nem sequer representava o deck. Agora a amostra é espalhada: capa,
 * encerramento e o resto distribuído por igual. Continua barato (mesmo número de
 * renders e de imagens no prompt), mas passa a olhar o deck todo.
 */
export function sampleSlideIndexes(total: number, max: number): number[] {
  if (total <= 0 || max <= 0) return [];
  if (total <= max) return Array.from({ length: total }, (_, i) => i);

  const escolhidos = new Set<number>([0, total - 1]); // capa e encerramento sempre
  const restantes = max - escolhidos.size;

  for (let i = 1; i <= restantes; i++) {
    escolhidos.add(Math.round((i * (total - 1)) / (restantes + 1)));
  }

  // O arredondamento pode colidir com um índice já escolhido e devolver menos que
  // `max`; completa com os vizinhos ainda livres para não desperdiçar amostra.
  for (let i = 1; i < total - 1 && escolhidos.size < max; i++) escolhidos.add(i);

  return [...escolhidos].sort((a, b) => a - b).slice(0, max);
}
