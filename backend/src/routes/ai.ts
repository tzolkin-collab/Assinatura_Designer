import { Router, Response, NextFunction } from 'express';
import { config } from '../config.js';
import { getGeminiClient } from '../ai/geminiClient.js';
import { stripCodeFences } from '../infra/jsonHelper.js';
import { createError } from '../middleware/errorHandler.js';
import { normalizeImage, isSupportedMimeType } from '../media/imageNormalizer.js';
import { generateWithRetry } from '../ai/geminiRetry.js';
import { requireBrandRole, EDITORS, type BrandRequest } from '../middleware/brandAccess.js';
import { estimateNativeAiMany, isNativeAiGateOn, toNativeAiFeature } from '../ai/nativeAiGate.js';
import { buildArtistAdvice, toDesignFormat, type ArtistAdvice } from '../ai/artistModel.js';
import { getSessionMeta } from '../studio/sessionStore.js';
import type { AuthRequest } from '../middleware/auth.js';

export const aiRouter = Router();

// GET /api/ai/native/estimate?features=chat,pipeline[&sessionId=...][&format=single]
// Expectativa de gasto da IA nativa, mostrada ANTES de a pessoa ativar o uso. Só devolve números
// agregados (mediana do histórico ou valor de referência); não expõe peça nem projeto.
// Quando a ação pode gerar a peça, vem junto o bloco `artist`: as opções de modelo da arte e a
// recomendada para ESTA peça, com o motivo (ai/artistModel.ts). A conversa só é lida se
// for de quem pergunta; senão a recomendação sai apenas do formato que a tela informou.
aiRouter.get('/native/estimate', async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const raw = String(req.query.features ?? req.query.feature ?? 'other');
    const features = raw.split(',').map((f) => toNativeAiFeature(f.trim())).slice(0, 5);
    const estimates = await estimateNativeAiMany(features);
    let artist: ArtistAdvice | undefined;
    if (estimates.some((e) => e.feature === 'pipeline')) {
      const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId : '';
      let session = sessionId ? await getSessionMeta(sessionId).catch(() => null) : null;
      if (session?.userId && session.userId !== req.user?.userId) session = null;
      artist = buildArtistAdvice({ session, formatHint: toDesignFormat(req.query.format) });
    }
    res.json({ data: { required: isNativeAiGateOn(), estimates, ...(artist ? { artist } : {}) } });
  } catch (error) {
    next(error);
  }
});

// Toda rota com :slug exige vínculo de edição com a marca (todas aqui geram ou editam
// design). Ficando no `param`, uma rota nova com :slug já nasce protegida — antes o
// slug era resolvido direto no handler e qualquer usuário logado gerava em qualquer marca.
aiRouter.param('slug', (req, res, next) =>
  requireBrandRole(EDITORS)(req as BrandRequest, res as Response, next as NextFunction),
);

// POST /api/ai/:slug/generate-briefing
aiRouter.post('/:slug/generate-briefing', async (req: BrandRequest, res: Response, next: NextFunction) => {
  try {
    const { industry, audience, keywords } = req.body;
    const brand = req.brand!;

    if (!industry || !audience) throw createError(400, 'Industry and audience are required');

    const prompt = `
Como um Diretor de Arte Especialista em IA, crie as diretrizes de marca (Brand Guidelines) e as instruções do Agente de IA para a marca "${brand.name}".
Setor: ${industry}
Público Alvo: ${audience}
Palavras-chave: ${(keywords || []).join(', ')}

Sua resposta deve estar ESTRITAMENTE no formato JSON com as seguintes chaves:
{
  "guidelines": "Resumo detalhado do tom de voz, identidade visual e regras de comunicação (max 3 parágrafos).",
  "agentPrompt": "Instrução no formato de 'System Prompt' (ex: Você é um assistente de IA focado em... Seu tom deve ser...)",
  "suggestedColors": ["#HEX1", "#HEX2", "#HEX3"]
}
Não retorne Markdown ou outras tags de formatação ao redor do JSON. Apenas o texto JSON puro validável.
`;

    const response = await generateWithRetry(getGeminiClient(), {
      model: config.models.utility,
      contents: prompt,
    });

    const rawText = stripCodeFences(response.text ?? '{}');

    let parsedData;
    try {
      parsedData = JSON.parse(rawText);
    } catch {
      throw createError(500, 'Failed to parse Gemini JSON output', 'AI_PARSE_ERROR');
    }

    res.json({ data: parsedData });
  } catch (error) {
    next(error);
  }
});

// POST /api/ai/:slug/extract-from-logo
aiRouter.post('/:slug/extract-from-logo', async (req: BrandRequest, res: Response, next: NextFunction) => {
  try {
    const { logoData, mimeType } = req.body;

    if (!logoData || typeof logoData !== 'string') throw createError(400, 'logoData is required');
    if (!mimeType || typeof mimeType !== 'string') throw createError(400, 'mimeType is required');
    if (!isSupportedMimeType(mimeType)) throw createError(400, `Tipo não suportado: ${mimeType}`);

    // Normaliza para formato aceito pelo Gemini (SVG → PNG, HEIC → JPEG, etc.)
    const inputBuffer = Buffer.from(logoData, 'base64');
    const normalized = await normalizeImage(inputBuffer, mimeType);
    const normalizedB64 = normalized.buffer.toString('base64');

    const prompt = `Analise este logotipo de marca e retorne APENAS um JSON válido com as seguintes chaves:
{
  "colors": ["#HEX1", "#HEX2", "#HEX3", "#HEX4", "#HEX5"],
  "fontRecommendation": "Nome de uma fonte Google Fonts que combina visualmente com este logo (ex: Playfair Display, Montserrat, Raleway)"
}
Extraia as 5 cores dominantes reais presentes no logo como hex codes. Sugira uma fonte que harmonize com o estilo do logo. Retorne apenas JSON puro, sem markdown.`;

    const response = await generateWithRetry(getGeminiClient(), {
      model: config.models.utility,
      contents: {
        role: 'user',
        parts: [
          { text: prompt },
          { inlineData: { mimeType: normalized.mimeType, data: normalizedB64 } },
        ],
      },
    });

    const rawText = stripCodeFences(response.text ?? '{}');

    let parsedData: { colors?: string[]; fontRecommendation?: string };
    try {
      parsedData = JSON.parse(rawText);
    } catch {
      throw createError(500, 'Falha ao interpretar resposta da IA');
    }

    res.json({ data: parsedData });
  } catch (error) {
    next(error);
  }
});
