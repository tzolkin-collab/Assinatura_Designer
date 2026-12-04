// Mede modelos candidatos do Gemini na ARTE: o mesmo pedido, com o prompt real do artista
// (design/htmlDesign.ts), enviado a cada modelo. Não usa banco, fila nem Redis, e a marca do
// pedido é fictícia. GASTA API DE VERDADE: só rodar com autorização, e sempre com teto.
//
// Uso (na pasta backend):
//   MEDIR_GEMINI_API_KEY=<chave> OUT_DIR=<pasta> CAP_USD=2 PIECES=post,deck \
//   MODELS=gemini-3.8-flash,gemini-3.1-pro-preview pnpm exec tsx scripts/medirModelosDaArte.ts
//
// PROBE=modelo1,modelo2 faz só uma chamada mínima a cada modelo e mostra qual modelo respondeu
// de fato (`modelVersion`): serve para conferir redirecionamento de modelo descontinuado.
//
// O gasto acumulado fica em OUT_DIR/gasto.json: várias execuções dividem o mesmo teto.
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import {
  buildSlideDocument,
  generateHtmlDesignBatched,
  type GenerateHtmlDesignInput,
  type HtmlDesignContent,
} from '../src/design/htmlDesign.js';
import { extractJsonObject } from '../src/infra/jsonHelper.js';

// Preço por milhão de tokens (entrada, saída com raciocínio), lido em aistudio.google.com/docs/pricing
// em 03/12/2026. Só serve para a trava de gasto e para a tabela deste script.
const PRICES: Record<string, { input: number; output: number }> = {
  'gemini-4-carbon': { input: 4, output: 20 },
  'gemini-4-neon': { input: 3, output: 15 },
  'gemini-4-hydrogen': { input: 1.5, output: 7.5 },
  'gemini-3.1-pro-preview': { input: 2, output: 12 },
  'gemini-3.8-flash': { input: 0.75, output: 3.75 },
  'gemini-3.6-flash': { input: 0.75, output: 3.75 },
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
  'gemini-2.5-pro': { input: 1.25, output: 10 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5 },
};
/** Modelo fora da tabela é tratado pelo preço mais alto dela: a trava erra para o lado seguro. */
const priceOf = (model: string) => PRICES[model] ?? { input: 4, output: 20 };

const OUT = process.env.OUT_DIR ?? '';
const CAP = Number(process.env.CAP_USD ?? '2');
const KEY = process.env.MEDIR_GEMINI_API_KEY ?? '';
const THINKING_BUDGET = Number(process.env.THINKING_BUDGET ?? '12288');
const RENDER = process.env.RENDER !== 'off';
const list = (v: string | undefined) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

if (!OUT || !KEY) {
  console.error('Faltou OUT_DIR ou MEDIR_GEMINI_API_KEY.');
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
const ledgerFile = path.join(OUT, 'gasto.json');
const ledger: { spentUsd: number; calls: number } = fs.existsSync(ledgerFile)
  ? JSON.parse(fs.readFileSync(ledgerFile, 'utf8'))
  : { spentUsd: 0, calls: 0 };
const saveLedger = () => fs.writeFileSync(ledgerFile, JSON.stringify(ledger, null, 2));

class BudgetStop extends Error {}

/** Pior caso realista de UMA chamada: 14 mil tokens de entrada, raciocínio no teto e 10 mil de saída. */
function worstCaseUsd(model: string): number {
  const p = priceOf(model);
  return (14_000 * p.input + (THINKING_BUDGET + 10_000) * p.output) / 1_000_000;
}

const ai = new GoogleGenAI({ apiKey: KEY });

interface CallRecord {
  model: string;
  servedBy: string | null;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  usd: number;
  finishReason: string | null;
  error: string | null;
}

async function callModel(
  model: string,
  params: { contents: string; systemInstruction?: string; json?: boolean; maxOutputTokens: number; thinkingBudget?: number },
  worstUsd: number,
): Promise<{ text: string; record: CallRecord }> {
  if (ledger.spentUsd + worstUsd > CAP) {
    throw new BudgetStop(`teto de US$ ${CAP} seria ultrapassado (gasto US$ ${ledger.spentUsd.toFixed(4)})`);
  }
  const started = Date.now();
  const record: CallRecord = {
    model, servedBy: null, ms: 0, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, usd: 0, finishReason: null, error: null,
  };
  try {
    const response = await ai.models.generateContent({
      model,
      contents: params.contents,
      config: {
        ...(params.systemInstruction ? { systemInstruction: params.systemInstruction } : {}),
        ...(params.json ? { responseMimeType: 'application/json' } : {}),
        maxOutputTokens: params.maxOutputTokens,
        ...(params.thinkingBudget !== undefined ? { thinkingConfig: { thinkingBudget: params.thinkingBudget } } : {}),
        abortSignal: AbortSignal.timeout(240_000),
      },
    });
    const u = response.usageMetadata;
    record.inputTokens = u?.promptTokenCount ?? 0;
    record.outputTokens = u?.candidatesTokenCount ?? 0;
    record.thinkingTokens = u?.thoughtsTokenCount ?? 0;
    record.servedBy = response.modelVersion ?? null;
    record.finishReason = response.candidates?.[0]?.finishReason ?? null;
    // Cobra pelo preço de quem respondeu de fato, quando a tabela conhece; senão, pelo modelo pedido.
    const p = PRICES[record.servedBy ?? ''] ?? priceOf(model);
    record.usd = (record.inputTokens * p.input + (record.outputTokens + record.thinkingTokens) * p.output) / 1_000_000;
    record.ms = Date.now() - started;
    ledger.spentUsd += record.usd;
    ledger.calls += 1;
    saveLedger();
    return { text: response.text ?? '', record };
  } catch (err) {
    record.ms = Date.now() - started;
    record.error = (err as Error).message.slice(0, 400);
    // Tempo estourado ainda é cobrado pelo provedor: conta o pior caso para a trava não ser otimista.
    if (/abort|timeout/i.test(record.error)) {
      ledger.spentUsd += worstUsd;
      saveLedger();
    }
    throw Object.assign(err as Error, { record });
  }
}

// ── A marca e as peças (fictícias, as mesmas para todos os modelos) ───────────

const brand: GenerateHtmlDesignInput['brand'] = {
  name: 'Estúdio Aurora',
  colors: ['#0B0B0B', '#FFFFFF', '#8C8C8C', '#E9E4DC'],
  primaryFonts: ['Fraunces', 'Inter'],
  guidelines:
    'Consultoria de marca própria para criadoras. Visual editorial em preto e branco, com muito respiro, ' +
    'tipografia grande e hierarquia clara. Sem gradiente chamativo, sem emoji, sem foto de banco de imagem, ' +
    'sem ícone decorativo genérico. O texto aprovado entra exatamente como está escrito.',
  logoUrl: null,
  assetUrls: [],
  presentationConfig: { visualVibe: 'editorial minimalista', boldness: 'balanced', photoPreference: 'minimal' },
};

interface Piece {
  id: string;
  input: GenerateHtmlDesignInput;
}

const PIECES: Record<string, Piece> = {
  post: {
    id: 'post',
    input: {
      prompt: 'Post único para o feed do Instagram anunciando a abertura da agenda de dezembro da consultoria.',
      format: 'single',
      width: 1080,
      height: 1350,
      slideCount: 1,
      brand,
      skeleton: [
        {
          title: 'Agenda de dezembro aberta',
          goal: 'Anunciar a abertura da agenda e levar a pessoa ao link da bio',
          layout_type: 'title-hero',
          order: 0,
          copy: 'Agenda de dezembro aberta\nÚltimas 6 vagas para a consultoria de marca própria\nAgende pelo link da bio',
        },
      ],
    },
  },
  deck: {
    id: 'deck',
    input: {
      prompt: 'Apresentação comercial curta da consultoria de marca própria, para enviar a uma criadora interessada.',
      format: 'presentation',
      width: 1920,
      height: 1080,
      slideCount: 3,
      brand,
      skeleton: [
        {
          title: 'Sua marca própria em 90 dias',
          goal: 'Capa: dizer a promessa em uma frase',
          layout_type: 'title-hero',
          order: 0,
          copy: 'Sua marca própria em 90 dias\nConsultoria para criadoras que querem vender produto com o próprio nome',
        },
        {
          title: 'Por que a maioria trava',
          goal: 'Mostrar os três motivos que impedem a criadora de lançar',
          layout_type: 'content-split',
          order: 1,
          copy:
            'Por que a maioria trava\nNão sabe por qual produto começar\nNão tem fornecedor de confiança\n' +
            'Tem medo de investir e não vender',
        },
        {
          title: 'O que entregamos',
          goal: 'Provar com números o resultado do método',
          layout_type: 'metrics',
          order: 2,
          copy:
            'O que entregamos\n90 dias do briefing ao primeiro lote\n3 fornecedores validados por projeto\n' +
            '12 encontros individuais',
        },
      ],
    },
  },
};

/** Quantas linhas do texto aprovado aparecem inteiras no HTML (sem tags, sem diferença de caixa ou espaço). */
function copyFidelity(design: HtmlDesignContent, piece: Piece): { found: number; total: number } {
  const norm = (s: string) => s.toLowerCase().replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  let found = 0;
  let total = 0;
  piece.input.skeleton?.forEach((item, i) => {
    const text = norm((design.slides[i]?.html ?? '').replace(/<[^>]+>/g, ' '));
    for (const line of (item.copy ?? '').split('\n')) {
      total += 1;
      if (text.includes(norm(line))) found += 1;
    }
  });
  return { found, total };
}

async function render(design: HtmlDesignContent, base: string): Promise<string[]> {
  const files: string[] = [];
  const { renderHtmlToBase64 } = await import('../src/export/htmlRaster.js');
  for (let i = 0; i < design.slides.length; i++) {
    const doc = buildSlideDocument(design.slides[i]!, design.fonts ?? ['Inter'], design.width, design.height);
    fs.writeFileSync(`${base}-s${i + 1}.html`, doc);
    const b64 = await renderHtmlToBase64(doc, { width: design.width, height: design.height, maxDim: 1280 });
    const file = `${base}-s${i + 1}.png`;
    fs.writeFileSync(file, Buffer.from(b64, 'base64'));
    files.push(file);
  }
  return files;
}

async function measure(model: string, piece: Piece) {
  const calls: CallRecord[] = [];
  const started = Date.now();
  const row: Record<string, unknown> = { piece: piece.id, model };
  try {
    const design = await generateHtmlDesignBatched(
      async (systemInstruction, userPrompt) => {
        try {
          const { text, record } = await callModel(
            model,
            { contents: userPrompt, systemInstruction, json: true, maxOutputTokens: 32768, thinkingBudget: THINKING_BUDGET },
            worstCaseUsd(model),
          );
          calls.push(record);
          return text || '{}';
        } catch (err) {
          const record = (err as { record?: CallRecord }).record;
          if (record) calls.push(record);
          throw err;
        }
      },
      piece.input,
      extractJsonObject,
    );
    const fidelity = copyFidelity(design, piece);
    Object.assign(row, {
      ok: true,
      slides: design.slides.length,
      slidesEsperados: piece.input.slideCount,
      fontes: design.fonts,
      textoAprovado: `${fidelity.found}/${fidelity.total}`,
    });
    if (RENDER) {
      try {
        row.imagens = await render(design, path.join(OUT, `${piece.id}-${model}`));
      } catch (err) {
        row.erroRender = (err as Error).message.slice(0, 300);
        design.slides.forEach((s, i) =>
          fs.writeFileSync(
            path.join(OUT, `${piece.id}-${model}-s${i + 1}.html`),
            buildSlideDocument(s, design.fonts ?? ['Inter'], design.width, design.height),
          ),
        );
      }
    }
  } catch (err) {
    Object.assign(row, { ok: false, erro: (err as Error).message.slice(0, 400), semVerba: err instanceof BudgetStop });
  }
  const sum = (k: 'inputTokens' | 'outputTokens' | 'thinkingTokens' | 'usd') => calls.reduce((a, c) => a + c[k], 0);
  Object.assign(row, {
    chamadas: calls.length,
    respondidoPor: [...new Set(calls.map((c) => c.servedBy).filter(Boolean))],
    segundos: Math.round((Date.now() - started) / 100) / 10,
    entrada: sum('inputTokens'),
    saida: sum('outputTokens'),
    raciocinio: sum('thinkingTokens'),
    usd: Math.round(sum('usd') * 10000) / 10000,
    finish: [...new Set(calls.map((c) => c.finishReason).filter(Boolean))],
    errosDeChamada: calls.map((c) => c.error).filter(Boolean),
  });
  return row;
}

async function main() {
  const results: Array<Record<string, unknown>> = [];

  for (const model of list(process.env.PROBE)) {
    try {
      const { record } = await callModel(model, { contents: 'Responda apenas: ok', maxOutputTokens: 256 }, 0.01);
      results.push({ sonda: model, respondidoPor: record.servedBy, usd: Math.round(record.usd * 1e6) / 1e6, ms: record.ms });
    } catch (err) {
      results.push({ sonda: model, erro: (err as Error).message.slice(0, 300) });
    }
    console.log(JSON.stringify(results[results.length - 1]));
  }

  for (const pieceId of list(process.env.PIECES)) {
    const piece = PIECES[pieceId];
    if (!piece) {
      console.log(`peça desconhecida: ${pieceId}`);
      continue;
    }
    for (const model of list(process.env.MODELS)) {
      const row = await measure(model, piece);
      results.push(row);
      console.log(JSON.stringify(row));
    }
  }

  const file = path.join(OUT, `resultado-${Date.now()}.json`);
  fs.writeFileSync(file, JSON.stringify(results, null, 2));
  console.log(`gasto acumulado: US$ ${ledger.spentUsd.toFixed(4)} de US$ ${CAP} em ${ledger.calls} chamadas`);
  process.exit(0);
}

main().catch((err) => {
  console.error('falhou:', (err as Error).message);
  process.exit(1);
});
