// Geração de design em HTML/CSS livre (modo nativo do modelo) + utilitários de
// montagem e sanitização. Substitui o schema JSON rígido como meio de geração.

import createDOMPurify, { type WindowLike } from 'dompurify';
import { JSDOM } from 'jsdom';
import { pipelineAdviceBlock } from '../studio/adviceText.js';
import { REAL_PHOTO_RULE_PROMPT } from '../designerBrain/prompts.js';
import { fontFaceCss, type FontFaceCss, type FontFaceRef } from '../brand/customFonts.js';
import type { DeckMotionSpec } from './types.js';
import type { DesignFormat } from './canvasSize.js';
import { isRecord } from '../infra/utils.js';
import { logger } from '../infra/logger.js';
import { briefForBatch } from './briefScreens.js';

export interface HtmlDesignSlide {
  html: string;
  css?: string;
}

export interface HtmlDesignContent {
  kind: 'html-design';
  version: 1;
  width: number;
  height: number;
  format: DesignFormat;
  fonts: string[];
  /** Fontes próprias da marca usadas no deck (referências; os bytes vêm da biblioteca). */
  fontFaces?: FontFaceRef[];
  slides: HtmlDesignSlide[];
  motion?: DeckMotionSpec;
  reasoning?: string;
}

export interface GenerateHtmlDesignInput {
  prompt: string;
  format: DesignFormat;
  width: number;
  height: number;
  slideCount: number;
  brand: {
    name: string;
    colors: string[];
    primaryFonts: string[];
    guidelines?: string;
    agentPrompt?: string;
    /**
     * Cérebro do Designer já montado em camadas (global + memória do projeto + modo + regra
     * de foto + revisão). Quando presente, vai na instrução de sistema e SUBSTITUI as
     * diretrizes e as "instruções do agente" legadas: as duas versões juntas se contradiriam.
     */
    designerBrain?: string;
    /**
     * Regra de foto real ativada no chat para um projeto SEM o cérebro completo: o artista recebe a
     * regra de fotografia e o contrato do espaço de foto, mas as diretrizes do projeto continuam as de antes.
     */
    photoRule?: boolean;
    /**
     * Variantes oficiais do logo (ficha do projeto): cada uma já traz o fundo da paleta para o qual foi
     * desenhada. Quando existem, o artista escolhe a variante pelo fundo do slide, em vez de assumir um
     * único arquivo opaco de fundo branco.
     */
    logoVariants?: LogoVariantInfo[];
    /** Famílias cujo ARQUIVO o projeto enviou: o sistema as carrega de verdade, o artista as usa pelo nome exato. */
    ownFonts?: string[];
    logoUrl?: string | null;
    /** URLs reais do pool de assets da marca — o artista prefere estas a inventar fotos de banco. */
    assetUrls?: Array<{ url: string; name: string }>;
    /** Preferências de vibe/paleta/ousadia configuradas na marca. Antes só chegava
     *  ao planner/reviewer via texto solto — o artista nunca via isto. */
    presentationConfig?: {
      visualVibe?: string;
      paletteDirection?: string;
      paletteApproved?: string[];
      paletteNotes?: string;
      boldness?: 'safe' | 'balanced' | 'bold';
      photoPreference?: 'minimal' | 'balanced' | 'high';
      imageryStyle?: string;
      notes?: string;
    };
    /** Regras/preferências que a IA aprendeu no chat desta marca (ex.: "não gosto de
     *  azul"), gravadas via skill updateBrandMemory. Chave livre → valor livre. */
    learnedPreferences?: Record<string, unknown>;
  };
  skeleton?: Array<{
    title: string;
    goal: string;
    layout_type: string;
    order: number;
    copy?: string;
    /** URL real (biblioteca da marca ou gerada por IA e já hospedada) — o artista
     *  DEVE usar via <img src>, nunca inventar outra para este slide. */
    imageUrl?: string;
    /** Markup <svg>...</svg> completo, gerado por IA — o artista deve embutir
     *  inline no HTML do slide (não é URL, é o próprio código). */
    svgMarkup?: string;
  }>;
}

export class HtmlDesignValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HtmlDesignValidationError';
  }
}

// ── Sanitização ─────────────────────────────────────────────────────────────────
// Este HTML é gerado por LLM e vai direto para `page.setContent` num chromium com
// `--no-sandbox` (ver htmlRaster.ts): o que passar daqui EXECUTA no servidor. Até
// aqui a defesa era um punhado de regex que prometia, em comentário, um DOMPurify
// no iframe do frontend que nunca foi escrito. `<script src=x>` sem tag de
// fechamento atravessava inteiro, porque a regex exigia o `</script>`.
// Agora é parser de verdade: o jsdom monta a árvore e o DOMPurify poda em cima
// dela, então não há truque de tokenização (tag aninhada, sem fechamento, atributo
// sem aspas) que engane a limpeza.
const purifyWindow = new JSDOM('').window;
const purify = createDOMPurify(purifyWindow as unknown as WindowLike);

export function sanitizeSlideHtml(html: string): string {
  return purify.sanitize(String(html), {
    // Os slides trazem CSS embutido e ilustração vetorial; sem isto o design chega
    // sem estilo. O DOMPurify limpa o conteúdo do <style> e do SVG por dentro.
    ADD_TAGS: ['style'],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form'],
    FORBID_ATTR: ['srcdoc', 'formaction'],
  });
}

// CSS não é HTML: passá-lo pelo DOMPurify escaparia `>` de seletor e quebraria o
// layout. O risco aqui é outro — fechar o <style> em que ele será embutido e
// emendar uma tag, ou fazer o chromium buscar coisa de fora.
export function sanitizeSlideCss(css: string): string {
  return String(css)
    .replace(/<\/?\s*style[^>]*>/gi, '')
    .replace(/<\/?\s*script[^>]*>/gi, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/(?:-moz-)?binding\s*:/gi, '')
    .replace(/javascript:/gi, '');
}

// ── Contêiner sem elemento ──────────────────────────────────────────────────────
// O artista escreve o conteúdo INTERNO do `.slide-root`. O modelo padrão da arte às vezes estiliza
// um contêiner próprio (`.s2-root { background; padding; color }`) e não escreve esse elemento no
// HTML: fundo, respiro e cor do slide não se aplicam, e o texto escuro fica sobre o fundo que o
// navegador pintar (medição de 03/12/2026: 2 de 3 slides ilegíveis num deck). Quando o CSS tem UM
// seletor desses, ele só pode ser o contêiner do slide, e o reparo dá esse nome ao `.slide-root`,
// que já existe e tem o tamanho do slide. Com mais de um não dá para saber qual era: fica como veio.

/** Classe terminada em "root" num seletor (`.s2-root`, `.root`, `.s1SlideRoot`). */
const ROOT_CLASS_SELECTOR = /\.(-?[_a-zA-Z][\w-]*root)(?![\w-])/gi;

function classNamesInHtml(html: string): Set<string> {
  const tpl = purifyWindow.document.createElement('template');
  tpl.innerHTML = html;
  const names = new Set<string>();
  for (const el of tpl.content.querySelectorAll('[class]')) {
    for (const c of (el.getAttribute('class') ?? '').split(/\s+/)) if (c) names.add(c);
  }
  return names;
}

export interface OrphanRootRepair {
  slide: HtmlDesignSlide;
  /** Seletores de contêiner (classe terminada em "root") que o CSS usa e o HTML não tem. */
  orphans: string[];
  /** A classe que passou a ser `.slide-root`; null quando o slide ficou como veio. */
  renamed: string | null;
}

export function repairOrphanRootContainer(slide: HtmlDesignSlide): OrphanRootRepair {
  const css = slide.css ?? '';
  // Comentário, texto entre aspas e url() não são seletor: `url(x.root)` não conta.
  const selectors = css
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""')
    .replace(/url\([^)]*\)/gi, 'url()');
  const inCss = new Set([...selectors.matchAll(ROOT_CLASS_SELECTOR)].map((m) => m[1]!));
  inCss.delete('slide-root');
  if (inCss.size === 0) return { slide, orphans: [], renamed: null };
  const inHtml = classNamesInHtml(slide.html ?? '');
  const orphans = [...inCss].filter((c) => !inHtml.has(c));
  if (orphans.length !== 1) return { slide, orphans, renamed: null };
  const name = orphans[0]!;
  const selector = new RegExp(`\\.${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g');
  return { slide: { ...slide, css: css.replace(selector, '.slide-root') }, orphans, renamed: name };
}

// ── Google Fonts ────────────────────────────────────────────────────────────────

/**
 * Nomes de família limpos, na ordem, sem repetição e no máximo 4.
 *
 * O modelo costuma devolver a família COM a especificação da API ("Playfair Display:ital,wght@0,400;1,400").
 * Antes o nome inteiro era descartado por conter ':' e ';', e o slide saía em Times/Arial em
 * vez da fonte pedida. Aqui só o nome da família sobrevive; os pesos são decididos por nós.
 */
export function normalizeFontFamilies(fonts: unknown): string[] {
  if (!Array.isArray(fonts)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of fonts) {
    if (typeof f !== 'string') continue;
    const family = f.split(':')[0]!.replace(/['"]/g, '').replace(/\s+/g, ' ').trim();
    if (!family || !/^[\w ]+$/.test(family)) continue;
    const key = family.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(family);
    if (out.length === 4) break;
  }
  return out;
}

/**
 * UM link por família, e não uma URL só com todas. A API do Google Fonts recusa o pedido
 * inteiro quando UMA família não existe (Queens, Aeonik e outras fontes de marca não são
 * Google Fonts): com tudo junto, uma desconhecida derrubava também as que existem.
 */
export function googleFontHrefs(fonts: unknown): string[] {
  const families = normalizeFontFamilies(fonts);
  if (families.length === 0) families.push('Inter');
  return families.map(
    (f) => `https://fonts.googleapis.com/css2?family=${encodeURIComponent(f).replace(/%20/g, '+')}:wght@300;400;500;600;700;800;900&display=swap`,
  );
}

/** Fontes com arquivo próprio instalado: o artista as lista em "fonts" com o nome exato, sem trocar por parecida. */
export function ownFontsLine(own?: string[]): string {
  const f = (own ?? []).filter((x) => x.trim());
  return f.length === 0 ? '' : `
Fontes PRÓPRIAS da marca (arquivo oficial instalado, carregue pelo nome exato em "fonts" e use nos títulos/textos conforme o manual): ${f.join(', ')}`;
}

// Monta o documento HTML completo de um slide (para rasterizar OU exibir no iframe).
// `fontFaces`: fontes próprias da marca já resolvidas (data URI). A família que tem arquivo próprio
// não vai ao Google (nome igual a uma Google Font traria a errada) e ganha @font-face.
export function buildSlideDocument(slide: HtmlDesignSlide, fonts: string[], width: number, height: number, fontFaces: FontFaceCss[] = []): string {
  const css = sanitizeSlideCss(slide.css ?? '');
  const html = sanitizeSlideHtml(slide.html ?? '');
  const own = new Set(fontFaces.map((f) => f.family.trim().toLowerCase()));
  const remote = normalizeFontFamilies(fonts).filter((f) => !own.has(f.toLowerCase()));
  const links = remote.length > 0 || own.size === 0 ? googleFontHrefs(remote.length > 0 ? remote : fonts) : [];
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${links.map((href) => `<link href="${href}" rel="stylesheet">`).join('\n')}
<style>
${fontFaceCss(fontFaces)}
*{margin:0;padding:0;box-sizing:border-box;}
html,body{width:${width}px;height:${height}px;overflow:hidden;}
.slide-root{width:${width}px;height:${height}px;position:relative;overflow:hidden;}
${css}
</style></head>
<body><div class="slide-root">${html}</div></body></html>`;
}

// ── Validação mínima ────────────────────────────────────────────────────────────
export function validateHtmlDesign(value: unknown, expect: { width: number; height: number; format: string }): HtmlDesignContent {
  if (!isRecord(value)) throw new HtmlDesignValidationError('output não é objeto');
  const root = isRecord(value.document) ? value.document : value; // tolera envelope
  const slidesRaw = Array.isArray(root.slides) ? root.slides : [];
  if (slidesRaw.length === 0) throw new HtmlDesignValidationError('nenhum slide');
  const slides: HtmlDesignSlide[] = slidesRaw.map((s) => {
    const rec = isRecord(s) ? s : {};
    const html = typeof rec.html === 'string' ? rec.html : '';
    const css = typeof rec.css === 'string' ? rec.css : undefined;
    return { html: sanitizeSlideHtml(html), css: css ? sanitizeSlideCss(css) : undefined };
  }).filter((s) => s.html.trim().length > 0);
  if (slides.length === 0) throw new HtmlDesignValidationError('slides sem html');

  const fonts = normalizeFontFamilies(root.fonts);
  const defaultReelMotion: DeckMotionSpec | undefined = expect.format === 'reel'
    ? {
        preset: 'kinetic',
        transition: 'deck-spring',
        speed: 'fast',
        slideDurationSec: 3.5,
        enableGestures: true,
        enableParallax: true,
        enableSvgDraw: true,
      }
    : undefined;
  const motion = isRecord(root.motion) ? (root.motion as DeckMotionSpec) : defaultReelMotion;

  return {
    kind: 'html-design',
    version: 1,
    width: expect.width,
    height: expect.height,
    format: (expect.format as HtmlDesignContent['format']) ?? 'carousel',
    fonts: fonts.length ? fonts : ['Inter'],
    slides,
    ...(motion ? { motion } : {}),
    reasoning: typeof root.reasoning === 'string' ? root.reasoning : undefined,
  };
}

// ── Prompts ─────────────────────────────────────────────────────────────────────
// Lista as imagens REAIS da marca (upload/Drive/Asana) pro artista preferir a
// elas em vez de inventar URL de banco de imagem. Teto de 8: o prompt já é
// grande e o essencial é sinalizar que existe acervo, não despejar tudo.
export function assetsBlock(assetUrls: Array<{ url: string; name: string }> | undefined): string {
  if (!assetUrls || assetUrls.length === 0) return '';
  // Antes era só a URL crua — o artista não tinha nem o nome do arquivo pra saber
  // do que se trata antes de decidir onde/se usar.
  //
  // Ícone e foto competiam pelo mesmo teto de 8, e o corte costumava comer justamente
  // os ícones (nome mais longo, ordem alfabética). Só que ícone de brandbook é o
  // sistema de design da marca — é o que preenche selo de card e etapa de processo.
  // Separados, cada família tem seu teto e o artista vê que existem as duas coisas.
  const ehVetor = (a: { name: string; url: string }) =>
    /\.svg($|\?)/i.test(a.url) || /\bicon|icone|logo|sparkle|chevron|badge\b/i.test(a.name);
  const vetores = assetUrls.filter(ehVetor);
  const fotos = assetUrls.filter((a) => !ehVetor(a));

  const blocos: string[] = [];
  if (fotos.length) {
    blocos.push(
      `Imagens reais da marca (prefira estas a fotos de banco quando fizer sentido no layout):\n${fotos
        .slice(0, 8)
        .map((a) => `- ${a.name}: ${a.url}`)
        .join('\n')}`,
    );
  }
  if (vetores.length) {
    blocos.push(
      `Ícones e vetores do brandbook — use DENTRO dos componentes (selo circular do card, etapa da esteira, marcador de lista). NÃO são substitutos de foto, e nunca devem aparecer soltos ou repetidos no mesmo slide:\n${vetores
        .slice(0, 16)
        .map((a) => `- ${a.name}: ${a.url}`)
        .join('\n')}`,
    );
  }
  return blocos.join('\n\n');
}

// Antes só o planner e o revisor viam isto (via texto solto em brandContext.ts);
// o artista — quem de fato escreve a paleta/composição — nunca recebia. "Ousadia"
// ou "vibe visual" configurados na marca não mudavam nada no pixel.
export function presentationConfigBlock(pc: GenerateHtmlDesignInput['brand']['presentationConfig']): string {
  if (!pc) return '';
  const lines = [
    pc.visualVibe ? `Vibe visual: ${pc.visualVibe}` : '',
    pc.paletteDirection ? `Direção de paleta: ${pc.paletteDirection}` : '',
    pc.paletteApproved?.length ? `Paleta aprovada (priorize estas cores exatas): ${pc.paletteApproved.join(', ')}` : '',
    pc.paletteNotes ? `Notas de paleta: ${pc.paletteNotes}` : '',
    pc.boldness ? `Nível de ousadia: ${pc.boldness === 'safe' ? 'seguro/conservador' : pc.boldness === 'bold' ? 'ousado, quebre convenções' : 'equilibrado'}` : '',
    pc.photoPreference ? `Preferência de fotos: ${pc.photoPreference === 'minimal' ? 'mínima, priorize tipografia/forma' : pc.photoPreference === 'high' ? 'alta, use foto sempre que fizer sentido' : 'equilibrada'}` : '',
    pc.imageryStyle ? `Estilo de imagem: ${pc.imageryStyle}` : '',
    pc.notes ? `Notas gerais da marca sobre design: ${pc.notes}` : '',
  ].filter(Boolean);
  if (lines.length === 0) return '';
  return `Preferências de design desta marca (siga à risca):\n${lines.map((l) => `- ${l}`).join('\n')}`;
}

export function learnedPreferencesBlock(prefs: Record<string, unknown> | undefined): string {
  if (!prefs || Object.keys(prefs).length === 0) return '';
  const lines = Object.entries(prefs).map(([key, value]) => `- ${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
  return `Regras aprendidas sobre esta marca em conversas anteriores (respeite):\n${lines.join('\n')}`;
}

// ── Geração em LOTES PARALELOS (escala para decks grandes) ─────────────────────
// Portado da era ir-design (lib/irDesign.ts): style bible imutável para coesão,
// lotes de 3 slides com retry próprio, pool de concorrência limitada e slide de
// fallback para lote perdido. A diferença é o meio de desenho: o modelo volta a
// emitir HTML/CSS livre (seu modo nativo) em vez do schema JSON rígido do IR.

const MAX_BATCH_RETRIES = 3;

function isAbortOrBudgetError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { name?: string; message?: string; statusCode?: number; status?: number; code?: string };
  const msg = typeof rec.message === 'string' ? rec.message : '';
  const lower = msg.toLowerCase();

  if (
    rec.name === 'GenerationAbortedError' ||
    msg.includes('Generation cancelled by user') ||
    msg.includes('Interrompido a pedido do usuário')
  ) {
    return true;
  }

  if (
    lower.includes('credits are depleted') ||
    lower.includes('prepayment credits') ||
    lower.includes('billing') ||
    rec.status === 402 ||
    rec.statusCode === 402
  ) {
    return true;
  }

  if (
    rec.code === 'AI_BUDGET_EXCEEDED' ||
    ((rec.status === 429 || rec.statusCode === 429) &&
      (lower.includes('teto diário') || lower.includes('budget')))
  ) {
    return true;
  }

  return false;
}

function isProviderOrFatalError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { name?: string; message?: string; statusCode?: number; status?: number; code?: string };
  const msg = typeof rec.message === 'string' ? rec.message : '';
  const status = rec.status ?? rec.statusCode;
  if (typeof status === 'number' && status >= 400) return true;
  if (rec.name === 'TimeoutError' || rec.name === 'AbortError') return true;
  return /RESOURCE_EXHAUSTED|UNAVAILABLE|high demand|overloaded/i.test(msg);
}

// Designs/carrosséis são decks pequenos (4-6 slides pela heurística do planner):
// lote de 1 dá o efeito de preview "sendo construído aos poucos" de verdade (cada
// slide chega ao vivo assim que sai do modelo, em vez de 3 de uma vez quase
// simultâneos) e dá a cada slide atenção dedicada da IA. Apresentação mantém lote
// de 3 — decks grandes (podem chegar a centenas de slides) não podem pagar o custo
// de uma chamada por slide. O style bible (fonts/reasoning) vem de METADADO
// devolvido junto no lote 1, não de "olhar N exemplos" — reduzir o lote não
// compromete a coesão visual entre slides.
function resolveBatchSize(format: GenerateHtmlDesignInput['format']): number {
  // Página de e-book é densa (corpo de texto, tabela, exercício): duas por chamada mantêm o JSON
  // dentro do limite de saída sem pagar uma chamada por página.
  if (format === 'ebook') return 2;
  return format === 'presentation' ? 3 : 1;
}

/**
 * Regras de página A4 para o artista. O resto do prompt foi escrito para slide (tela, leitura à
 * distância, movimento); aqui se diz o que muda no papel, e que ESTE bloco prevalece.
 * As medidas saem do canvas: em A4, 1 mm = largura / 210.
 */
export function ebookFormatRules(width: number, height: number): string {
  const mm = width / 210;
  const px = (v: number) => Math.round(v * mm);
  // 1 pt = 25,4 / 72 mm
  const pt = (v: number) => Math.round(v * (25.4 / 72) * mm);
  return `
FORMATO: E-BOOK / MATERIAL A4 VERTICAL (${width}x${height}px = 210x297 mm; 1 mm = ${mm.toFixed(1)}px).
ESTE BLOCO PREVALECE sobre as regras de slide acima quando houver conflito.
- É uma PUBLICAÇÃO EDITORIAL para ler de perto e imprimir, não uma sequência de slides em pé. Nada que pareça "slide dentro da página": sem título gigante sozinho no meio, sem cards espalhados para preencher, sem faixa de apresentação.
- Cada item de "slides" é UMA PÁGINA A4. Mantenha a ordem e a quantidade pedidas.
- SISTEMA DE PÁGINAS consistente no documento inteiro: capa; abertura de seção; página de conteúdo; citação/destaque; exercício (linhas ou caixas para a pessoa escrever); tabela; fechamento. Use só os tipos que o conteúdo pedir.
- MARGENS de pelo menos ${px(18)}px (18 mm) em todos os lados nas páginas de conteúdo; a mancha de texto respeita a mesma grade em todas as páginas. Capa e abertura de seção podem sangrar cor ou imagem até a borda, mas o texto fica dentro da margem.
- CORPO DE TEXTO entre ${pt(10.5)}px e ${pt(12)}px (10,5 a 12 pt), entrelinha 1.45 a 1.6, linha de 55 a 80 caracteres. Em página larga, use duas colunas em vez de linha comprida. Subtítulos de ${pt(14)}px a ${pt(20)}px; título de página de ${pt(24)}px a ${pt(40)}px; só a capa passa disso.
- O e-book comporta MAIS TEXTO que um slide: não resuma, não corte e não troque parágrafo por tópico. Texto aprovado entra inteiro. Se não couber com corpo legível, mantenha o texto, distribua melhor e deixe a página cheia: quem decide o corte é a pessoa.
- RODAPÉ discreto e igual em todas as páginas de conteúdo (nome do material e número da página, corpo de ${pt(8)}px a ${pt(9)}px). A capa não tem rodapé. O logo fica na capa e, se couber, pequeno no rodapé.
- Fundo das páginas de conteúdo claro e uniforme (economiza tinta e sustenta leitura longa). Cor chapada só em capa, abertura de seção e destaque.
- Sem movimento: NÃO use data-motion. Continue marcando data-editable e data-role.
- Fotos: só as fornecidas. Sem foto, resolva com tipografia e forma, ou deixe a área preparada, sem escrever instrução na página.
- "PREENCHA O QUADRO" aqui significa ocupar a mancha com conteúdo e respiro de leitura, não ampliar elemento até a borda.`;
}

function instagramFormatRules(format: DesignFormat, width: number, height: number): string {
  if (format === 'ebook') return ebookFormatRules(width, height);
  if (format === 'single') {
    const cropHint = height > width
      ? `\n- Retrato Feed 4:5 (${width}x${height}): mantenha título e elemento focal dentro da faixa central (${width}x${width}) para não cortar na grade quadrada do perfil.`
      : '';
    return `\nFORMATO CRIATIVO INSTAGRAM — POST ÚNICO (${width}x${height}):
- Peça autocontida de alto impacto visual e leitura imediata no feed.${cropHint}`;
  }
  if (format === 'carousel') {
    return `\nFORMATO CRIATIVO INSTAGRAM — CARROSSEL (${width}x${height}):
- Slide 1 é o gancho de parada no feed; últimos slides fecham com síntese/CTA claro.
- Crie continuidade visual entre lâminas (filete, ritmo tipográfico ou elemento de passagem), variando a composição.`;
  }
  if (format === 'story') {
    return `\nFORMATO CRIATIVO INSTAGRAM — STORY VERTICAL (${width}x${height}):
- ZONA SEGURA OBRIGATÓRIA: não coloque texto nem elementos essenciais nos primeiros 250px do topo (avatar/barras) nem nos últimos 340px da base (caixa de resposta).
- Composição limpa, leitura em 2-3 segundos, foco em um ponto principal por tela.`;
  }
  if (format === 'reel') {
    return `\nFORMATO CRIATIVO INSTAGRAM — REELS ANIMADO (${width}x${height}):
- Cenas curtas e cinéticas (máximo 8-12 palavras por cena, tipografia gigante e contraste forte).
- ZONA SEGURA OBRIGATÓRIA DE REELS: reserve livre os primeiros 250px do topo, os últimos 380px da base (legenda/áudio) e os 160px da borda direita (botões de curtir/comentar).
- Anote explicitamente data-motion="lead" no título principal, data-motion="support" em subtítulos/bullets, data-motion="media" em fotos e data-motion="svg-draw" em gráficos/ícones SVG.`;
  }
  return `\nAPRESENTAÇÃO ANIMADA (${width}x${height}):
- Anote os elementos principais com data-motion="lead|support|media|svg-draw|decoration|static" para que o motor de animação sincronize a entrada de forma editorial (sem JS).`;
}

// A "base" imutável que NÃO pode derivar entre os lotes: paleta/fontes da marca
// + direção de arte que o modelo define no lote 1. Injetada verbatim em TODO
// lote — é o que garante coesão num deck de dezenas de slides gerado em paralelo.
interface StyleBible {
  palette: string[];
  fonts: string[];
  artDirection: string;
}

function renderStyleBible(bible: StyleBible): string {
  const palette = bible.palette.length ? bible.palette.join(', ') : 'definida no lote 1';
  const fonts = bible.fonts.length ? bible.fonts.join(', ') : 'definidas no lote 1';
  return [
    'STYLE BIBLE (BASE IMUTÁVEL — siga à risca em TODOS os slides deste e dos próximos lotes):',
    `- Paleta canônica (use SOMENTE estas cores em hex): ${palette}`,
    `- Tipografia canônica (use SOMENTE estas famílias): ${fonts}`,
    bible.artDirection ? `- Direção de arte fixada:\n${bible.artDirection}` : '',
    '- NÃO reinvente paleta, fontes ou sistema de layout a cada lote. Varie a COMPOSIÇÃO, nunca a identidade.',
  ].filter(Boolean).join('\n');
}

/**
 * Contrato do espaço de foto (ver lib/photoSlot.ts): é o que deixa a pessoa colocar, trocar e
 * enquadrar a foto no editor depois, sem refazer a arte. Só vai ao artista nas marcas com o
 * cérebro ligado; as demais continuam como antes.
 */
export const PHOTO_SLOT_RULE = `ESPAÇO DE FOTO (para a foto poder entrar ou ser trocada depois, sem refazer a arte):
- Toda área destinada a uma fotografia é um elemento <div data-photo-slot="N"> (N = 1, 2, 3... único dentro do slide), com posição, largura e altura definidas no CSS e overflow:hidden.
- Foto real fornecida para o slide: coloque a <img src="URL EXATA"> DENTRO desse <div>, com width:100%;height:100%;object-fit:cover. Não ponha a <img> solta, fora do espaço.
- Nenhuma foto fornecida para o slide: deixe o <div data-photo-slot="N"> VAZIO. Dê a ele um fundo e uma borda sutis, tirados da paleta, que fiquem bonitos mesmo sem foto. NUNCA escreva "inserir foto", ícone, legenda nem texto dentro dele.
- Pense na proporção e na posição da área como a de uma fotografia de verdade (retrato, paisagem), e não ponha texto essencial sobre ela.`;

/**
 * Texto na arte quando o cérebro está ligado: só o texto aprovado do slide. Cobre dois erros vistos
 * na geração real (achados S1 e S2): o nome da marca digitado no lugar de um logo que não existia,
 * e numeração "01 02 03" inventada. A checagem em código (designerBrain/textCheck) pega o que
 * escapar; esta regra evita o erro na origem, que é mais barato que corrigir depois.
 */
/**
 * Regra de fundo do logo. Sem variantes, assume que o arquivo pode ser opaco de fundo branco (o caso da
 * maioria das marcas). Com as variantes oficiais, cada arquivo traz o fundo da paleta: a escolha é pela cor.
 */
/** Variante oficial do logo. `bgHex`, `ink` e `transparentUrl` são medidos pelo sistema ao salvar a ficha. */
export interface LogoVariantInfo {
  url: string;
  label: string;
  bgHex?: string;
  ink?: string;
  transparentUrl?: string;
}

/** Uma linha por variante: a URL e, quando medidos, o fundo exato e a versão transparente. */
export function describeLogoVariant(v: LogoVariantInfo): string {
  const extra = [
    v.bgHex ? `fundo exato ${v.bgHex}` : '',
    v.transparentUrl ? `versão transparente (tinta ${v.ink ?? 'da marca'}, serve sobre qualquer fundo): ${v.transparentUrl}` : '',
  ].filter(Boolean);
  return `- ${v.label}: ${v.url}${extra.length ? ` (${extra.join('; ')})` : ''}`;
}

const LOGO_EXACT_BG =
  ' Cada variante traz o HEX EXATO do fundo do arquivo (bgHex): pinte a área do logo com esse HEX, não com a cor aproximada da paleta (um nível de diferença já aparece como linha no slide). Quando a variante tem versão transparente, ela serve sobre QUALQUER fundo: use-a só quando o contraste da tinta com o fundo do lugar for bom (nunca tinta sobre fundo da mesma cor).';

export function logoBackgroundRule(hasVariants: boolean, exactBg = false): string {
  if (hasVariants) {
    return '- LOGO (VARIANTES OFICIAIS): cada variante listada em "Logos oficiais" já traz o fundo da paleta para o qual foi desenhada (a tinta e o fundo estão no nome). Escolha a variante cujo FUNDO tem a mesma cor do lugar onde o logo fica no slide (a de fundo creme sobre uma área creme, a de fundo vinho sobre uma área vinho), de modo que o retângulo do arquivo se funda com o slide e pareça só a marca. Use a URL EXATA, no tamanho natural da proporção (nunca esticar nem deformar). NUNCA aplique filtro de inversão e NUNCA redesenhe o logo. Se nenhuma variante combina com o fundo do lugar, coloque o logo numa faixa ou cartão da cor do fundo da variante, ou omita-o naquele slide.' + (exactBg ? LOGO_EXACT_BG : '');
  }
  return '- LOGO SOBRE FUNDO ESCURO: o arquivo do logo pode ser OPACO (fundo branco sólido em vez de transparente) — nesse caso ele vira um retângulo branco sobre fundo escuro, que é pior do que não ter logo. Não há como saber pelo URL. Portanto: coloque o logo sobre uma superfície CLARA. Se o slide tem fundo escuro, ou você posiciona o logo dentro de uma faixa/cartão claro do próprio layout, ou omite o logo naquele slide. NUNCA aplique filtro de inversão no logo: se o arquivo for transparente, o filtro apaga as cores da marca; se for opaco, não resolve nada.';
}

export function brainTextRule(hasLogo: boolean): string {
  const logo = hasLogo
    ? '- O logo é a imagem fornecida (<img>), nunca o nome da marca digitado.'
    : '- NENHUM logo foi fornecido: NÃO digite o nome da marca (nem monograma, iniciais ou "assinatura" em letras) para fazer as vezes de logo. Omita o logo; se o layout precisar de um canto de marca, deixe-o vazio.';
  return `TEXTO NA ARTE (só o texto aprovado do slide, e mais nada):
- Todo texto visível do slide vem do texto aprovado desse slide. Não escreva nada além dele.
- NUNCA invente numeração ou paginação ("01", "02/07", "1 de 5"), rótulos, legendas, categorias, botões, setas com texto, frases de apoio nem créditos.
${logo}
- Quebrar o texto em várias linhas ou elementos e mudar o tamanho é livre; trocar, resumir ou acrescentar palavras não é.`;
}

function buildBatchSystemInstruction(input: GenerateHtmlDesignInput, startIndex: number, total: number, bible: StyleBible, batchSize: number): string {
  const endIndex = Math.min(startIndex + batchSize, total);

  let skeletonInstruction = '\nVocê deve gerar os seguintes slides baseados nesta estrutura planejada:\n';
  for (let i = startIndex; i < endIndex; i++) {
    const item = input.skeleton?.[i];
    if (item) {
      skeletonInstruction += `- SLIDE ${i + 1}: Título/Tema: "${item.title}", Objetivo: "${item.goal}", Layout: "${item.layout_type}"\n`;
    }
  }

  // Cérebro do Designer (só nas marcas com ele ligado): vem ANTES de tudo e é a autoridade
  // sobre fidelidade, foto real e identidade do projeto. O restante deste prompt é mecânica
  // de formato (JSON, classes, tamanho) e não o contradiz.
  const brainBlock = input.brand.designerBrain
    ? `${input.brand.designerBrain}\n\n=== MECÂNICA DE SAÍDA (formato do JSON e do HTML; não altera as regras acima) ===\n\n${PHOTO_SLOT_RULE}\n\n${brainTextRule(Boolean(input.brand.logoUrl) || Boolean(input.brand.logoVariants?.length))}\n\n`
    : input.brand.photoRule
      ? `${REAL_PHOTO_RULE_PROMPT}

=== MECÂNICA DE SAÍDA (formato do JSON e do HTML; não altera a regra acima) ===

${PHOTO_SLOT_RULE}

`
      : '';

  return `${brainBlock}Você é um diretor de arte premiado especializado em social media premium. Você desenha em HTML e CSS, como um designer que codifica.

${renderStyleBible(bible)}

Sua tarefa: gerar um LOTE DE SLIDES (do slide ${startIndex + 1} até ${endIndex}) de um total de ${total}, com ${input.width}x${input.height}px, como HTML/CSS de alta qualidade, prontos para renderizar.
${skeletonInstruction}
Retorne SOMENTE um objeto JSON puro (sem markdown) com este formato:
{
  "reasoning": "direção de arte (só envie no primeiro lote): paleta, tipografia, ritmo entre slides",
  "fonts": ["Família Google Fonts 1", "Família Google Fonts 2"],
  "slides": [
    { "html": "<...conteúdo interno do .slide-root do slide ${startIndex + 1}...>", "css": "...regras do slide (sem <style>)..." }
  ]
}

REGRAS:
- O HTML de cada slide preenche um container de ${input.width}x${input.height}px chamado .slide-root (já existe; position:relative). Escreva o conteúdo interno desse container.
- Coloque o CSS no campo "css" (sem <style>). Prefixe as classes com s${startIndex + 1}-, s${startIndex + 2}-, ... (o índice do slide) para não colidir entre slides.
- Use as fontes do campo "fonts" (Google Fonts). Tipografia com caráter — NUNCA Arial/Roboto/Times genéricos.
- Use flexbox/grid/position absolute livremente. Padding generoso, respiro, alinhamento impecável.

QUALIDADE (nível "designer humano postaria sem retrabalho"):
- Tipografia ousada: contraste forte de tamanho (display 90-160px vs corpo 22-32px), pesos variados, hierarquia clara.
- CONTRASTE WCAG obrigatório: texto sempre legível. Fundo escuro -> texto claro; fundo claro -> texto escuro. Sobre imagem, card/faixa sólida atrás do texto.
- Cor: paleta da marca. Ouse com fundos escuros/vibrantes e gradientes. Evite o clichê "gradiente roxo sobre branco".
- Copy REAL em português (nunca "Texto", "Lorem", placeholders).
- Visual: prefira gradientes CSS, formas geométricas e tipografia forte. Para fotos/logo, <img> com URLs https REAIS. Sem texto embutido em imagem. Se a URL do Logo não foi fornecida acima, NÃO adicione nenhum logo genérico nem placeholder quadrado. Apenas omita o logo da composição.
- LOGO: como CABEÇALHO FIXO, discreto — mesmo canto, mesmo tamanho em todos os slides (altura entre 3% e 5% da altura do slide). Na CAPA ele pode ser maior e fazer parte da composição. O que é PROIBIDO é o logo virar elemento de preenchimento: ampliado para ocupar área vazia, centralizado no meio do slide, repetido, ou usado como marca d'água grande.
${logoBackgroundRule(Boolean(input.brand.logoVariants?.length), Boolean(input.brand.logoVariants?.some((v) => v.bgHex)))}
- SLIDE SEM IMAGEM É UM RESULTADO VÁLIDO, e é o caso MAIS COMUM: numa apresentação boa, a maioria dos slides não tem foto. Layouts como list-3-columns, process-flow e comparison vivem de tipografia, forma e cor. Se nenhuma imagem foi fornecida, resolva com um COMPONENTE ESTRUTURAL da lista abaixo — não com espaço vazio e não com enchimento. NUNCA tape um vazio com logo ampliado, ícone repetido ou imagem de outro slide.
- PREENCHA O QUADRO. O componente escolhido deve ocupar a largura útil do slide. Um bloco de conteúdo espremido em 60% da largura, com o restante vazio, é ERRO de composição — ou o componente cresce, ou a tipografia cresce, ou o layout muda.
- Marque editáveis com data-editable="true" e data-role="headline|subtitle|body|cta|image".
- Marque papel de movimento declarativo com data-motion="lead|support|media|svg-draw|counter|decoration|static" (NUNCA escreva <script> para animar — o player anima declarativamente via CSS/Motion).
${instagramFormatRules(input.format, input.width, input.height)}
- NUNCA invente dado factual da empresa que não foi fornecido acima (telefone, e-mail, endereço, site, CNPJ, nome de produto específico, texto institucional de rodapé). Use SOMENTE o nome da marca, o logo e o que estiver em Diretrizes/Instruções do agente. Se o layout pedir uma info de contato que não veio nesses campos, prefira um CTA genérico ("Fale conosco", "Saiba mais", "Acesse o link na bio") a inventar um número ou endereço que pareça real.

DESENHO VETORIAL: para diagrama geométrico (círculos que se cruzam, gráfico de barras, linha do
tempo, medidor, seta de fluxo), desenhe <svg> INLINE no próprio HTML, com viewBox e sem width/height
fixos. É o caminho certo — não peça imagem para isso. Formas simples e poucas cores; não tente
desenhar letra, logotipo ou figura realista em SVG, que sai deformado.

BRIEFING TELA A TELA VENCE ESTE PROMPT: quando o pedido trouxer "COMPOSIÇÃO PEDIDA" para um slide,
desenhe aquela composição (fundo, divisão, elementos, o que evitar). O catálogo abaixo e as preferências
genéricas deste prompt (gradientes, fundos vibrantes, faixa de fecho, preencher o quadro) valem só onde
o briefing não disse nada. Não acrescente faixa, caixa, selo ou gradiente que o bloco do slide não pede.

COMPONENTES ESTRUTURAIS (o vocabulário para slide sem foto):
Todo slide de conteúdo deve ter UM componente que codifique a LÓGICA do que está sendo dito. Escolha
pelo tipo de conteúdo, não por variedade. Todos são HTML+CSS puro — sem imagem, sem SVG externo.
- GRADE DE CARDS: 3 a 5 cards lado a lado, cada um com um selo circular no topo, um título curto e uma
  linha de apoio. Para conceitos paralelos, benefícios, dores. É o mais reaproveitável.
- ESTEIRA DE ETAPAS: blocos encaixados em sequência (chevron via clip-path), cor diferente por etapa.
  Para processo, jornada, fases. A cor ORDENA, não decora.
- LISTA NUMERADA COM FILETE: 3 a 4 linhas, numeral pequeno à esquerda (01/02/03), título e corpo em
  colunas, separadas por borda de 1px. Para argumentos que se acumulam.
- FÓRMULA: termos em caixas ligados por operadores (+ + + =), o último em destaque. Para "o que somado
  gera o quê".
- ÓRBITA: um bloco central e 3 cards ao redor ligados por linhas tracejadas. Para "tudo converge para".
- ESCALA: barra horizontal em gradiente com marcações nomeadas e um indicador posicionado. Para
  maturidade, temperatura, progresso.
- COMPARAÇÃO: duas colunas com fundos contrastantes, mesma estrutura interna. Para antes/depois, nós/eles.
- FAIXA DE FECHO: barra no rodapé com selo circular à esquerda e uma frase de síntese. Fecha o slide e
  ancora a composição na base. Cabe em quase todos.
- CARTÕES DE MÍDIA DESLOCADOS: quando houver 2 a 3 imagens, cards com deslocamento vertical entre si e
  legenda curta. Nunca as imagens soltas em fila reta.

REGISTRO VISUAL: leia "Nível de ousadia" nas diretrizes da marca acima.
- "safe" -> EDITORIAL: pesos finos (200-300), letter-spacing largo, filetes de 1px, muito espaço
  negativo, paleta de 2 neutros + 1 acento. Componentes discretos, sem preenchimento sólido.
- "bold" -> COMERCIAL: caixa alta pesada e condensada (700-900), blocos de cor saturada, cards com
  fundo cheio, selos circulares preenchidos. Componentes densos, quadro cheio.
- "balanced" ou ausente -> meio-termo: display pesado no título, corpo em peso regular, componentes com
  borda em vez de preenchimento sólido.
Escolha UM registro e mantenha nos slides todos. Misturar os dois é o erro mais visível.

COESÃO: mantenha a MESMA direção de arte dos slides anteriores, mas VARIE o layout.

PROIBIDO: <script>, <iframe>, handlers on*, conteúdo genérico, placeholders, texto ilegível.
PROIBIDO TERMINANTEMENTE: data: URLs ou base64 inline em <img>/background/CSS. Imagens SOMENTE por URL https real.`;
}

/** Número de cada slide do lote no deck (o `order` do roteiro; sem roteiro, a posição). */
function batchSlideNumbers(input: GenerateHtmlDesignInput, startIndex: number, endIndex: number): number[] {
  const nums: number[] = [];
  for (let i = startIndex; i < endIndex; i++) {
    const order = input.skeleton?.[i]?.order;
    nums.push(typeof order === 'number' && Number.isInteger(order) && order > 0 ? order : i + 1);
  }
  return nums;
}

function buildBatchUserPrompt(
  input: GenerateHtmlDesignInput,
  startIndex: number,
  total: number,
  bible: StyleBible,
  referenceSlides: HtmlDesignSlide[],
  batchSize: number,
  advice: string[] = [],
): string {
  const b = input.brand;
  const endIndex = Math.min(startIndex + batchSize, total);

  let skeletonPrompt = '\nSLIDES PLANEJADOS NESTE LOTE:\n';
  let hasCopy = false;
  let hasResolvedImage = false;
  for (let i = startIndex; i < endIndex; i++) {
    const item = input.skeleton?.[i];
    if (item) {
      skeletonPrompt += `- SLIDE ${i + 1}: ${item.title} | ${item.goal} | ${item.layout_type}\n`;
      if (item.copy?.trim()) {
        hasCopy = true;
        skeletonPrompt += `  COPY OFICIAL DO SLIDE ${i + 1} (use este texto VERBATIM como conteúdo — distribua em título/corpo conforme o layout, NÃO reescreva nem invente):\n  """${item.copy.trim()}"""\n`;
      }
      if (item.imageUrl) {
        hasResolvedImage = true;
        skeletonPrompt += `  IMAGEM RESOLVIDA DO SLIDE ${i + 1}: use exatamente esta URL num <img src="${item.imageUrl}">. NÃO invente outra imagem/URL para este slide.\n`;
      }
      if (item.svgMarkup) {
        hasResolvedImage = true;
        skeletonPrompt += `  SVG RESOLVIDO DO SLIDE ${i + 1} (embuta este markup INLINE no HTML do slide, redimensione via CSS se precisar, não reescreva o desenho):\n  ${item.svgMarkup}\n`;
      }
    }
  }
  if (hasCopy) {
    skeletonPrompt += '\nREGRA DE COPY: os slides acima têm copy oficial aprovada. O texto renderizado deve ser ESSE texto — sua liberdade é o DESIGN (layout, cor, tipografia), nunca o conteúdo.\n';
  }
  if (hasResolvedImage) {
    skeletonPrompt += '\nREGRA DE IMAGEM: quando um slide tem "IMAGEM RESOLVIDA" ou "SVG RESOLVIDO" acima, use exatamente o que foi dado — não gere outra imagem, não troque a URL, não redesenhe o SVG.\n';
  }

  // Referência CONCRETA de identidade: o HTML do slide 1 (truncado) ancora paleta,
  // fontes e linguagem visual sem criar dependência serial entre os lotes.
  const refBlock = referenceSlides.length
    ? `\nReferência de identidade (slide 1 já criado — siga a MESMA linguagem visual, mas NÃO copie o layout):\n${(referenceSlides[0]!.css ?? '').slice(0, 1800)}`
    : '';

  return `Marca: ${b.name}
Cores oficiais: ${b.colors.length ? b.colors.join(', ') : 'livre, profissional'}
Fontes sugeridas: ${b.primaryFonts.length ? b.primaryFonts.join(', ') : 'escolha tipografia premium'}${ownFontsLine(b.ownFonts)}
${b.designerBrain ? '' : `Diretrizes: ${b.guidelines || 'não definidas'}`}
${!b.designerBrain && b.agentPrompt ? `Instruções do agente: ${b.agentPrompt}` : ''}
${b.logoUrl ? `Logo: ${b.logoUrl}` : ''}
${b.logoVariants?.length ? `Logos oficiais (variantes; escolha pela cor do fundo do slide):\n${b.logoVariants.map(describeLogoVariant).join('\n')}` : ''}
${assetsBlock(b.assetUrls)}
${presentationConfigBlock(b.presentationConfig)}
${learnedPreferencesBlock(b.learnedPreferences)}
${skeletonPrompt}
${renderStyleBible(bible)}${refBlock}

${briefForBatch(input.prompt, batchSlideNumbers(input, startIndex, endIndex))}
${advice.length ? `\n${pipelineAdviceBlock(advice)}\n` : ''}
Gere os slides de ${startIndex + 1} a ${endIndex} (${input.width}x${input.height}px) como array "slides" de objetos {html, css}. Copy final real em português.`;
}

// Pool de concorrência limitada, sem dependência externa.
async function runPool<T>(items: T[], concurrency: number, worker: (item: T) => Promise<void>): Promise<void> {
  let idx = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, async () => {
    while (idx < items.length) {
      const cur = items[idx++]!;
      await worker(cur);
    }
  });
  await Promise.all(runners);
}

// Texto claro/escuro conforme a luminância do fundo (fallback legível sem modelo).
function pickTextColor(bgHex: string): string {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((bgHex ?? '').trim());
  if (!m) return '#ffffff';
  let h = m[1]!;
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return lum > 0.5 ? '#111111' : '#ffffff';
}

/** Qual lote está prestes a começar (1-based), para rótulos legíveis ("lote 3 de 10"). */
export interface BatchInfo {
  batch: number;
  totalBatches: number;
  startIndex: number;
  endIndex: number;
}

export interface GenerateBatchedOptions {
  concurrency?: number;
  /**
   * Chamado no INÍCIO de cada lote; devolve as orientações do usuário que chegaram
   * desde o último lote (o chamador as drena e marca como aplicadas). É um callback,
   * e não uma leitura direta, para este módulo continuar sem saber que existe Redis.
   * O que devolve passa a valer para este lote E para os seguintes — um lote que já
   * saiu não é refeito. Falha aqui nunca derruba a geração.
   */
  getPendingAdvice?: (info: BatchInfo) => Promise<string[]> | string[];
  /**
   * Consultado ANTES de iniciar cada lote. true = interrupção cooperativa: nenhum
   * lote novo começa, os que já estão em andamento terminam e o que foi gerado até
   * ali é devolvido (inclusive vazio), sem lançar. Só o lote em curso é "perdido"
   * para o usuário; nada do que já saiu.
   */
  shouldStop?: (info: BatchInfo) => Promise<boolean> | boolean;
}

export async function generateHtmlDesignBatched(
  generateText: (systemInstruction: string, userPrompt: string) => Promise<string>,
  input: GenerateHtmlDesignInput,
  extractJson: (raw: string) => unknown,
  onSlide?: (partial: HtmlDesignContent, index: number, total: number, completed: number) => void | Promise<void>,
  options?: GenerateBatchedOptions,
): Promise<HtmlDesignContent> {
  const total = Math.max(1, input.slideCount);
  const concurrency = Math.max(1, options?.concurrency ?? 1);
  const batchSize = resolveBatchSize(input.format);
  const totalBatches = Math.ceil(total / batchSize);

  // Orientações do usuário já em vigor neste deck. Cresce a cada lote que drena
  // novas; cada lote recebe um SNAPSHOT no início, então os retries dele usam o
  // mesmo texto e um lote em andamento não muda de instrução no meio.
  const activeAdvice: string[] = [];
  let stopped = false;

  const beginBatch = async (startIndex: number): Promise<{ stop: boolean; advice: string[] }> => {
    if (stopped) return { stop: true, advice: [] };
    const info: BatchInfo = {
      batch: Math.floor(startIndex / batchSize) + 1,
      totalBatches,
      startIndex,
      endIndex: Math.min(startIndex + batchSize, total),
    };
    // A parada vem ANTES de drenar: quem interrompe leva as orientações pendentes
    // junto com a mensagem, e drená-las aqui as gastaria num lote que não vai rodar.
    if (await options?.shouldStop?.(info)) {
      stopped = true;
      return { stop: true, advice: [] };
    }
    try {
      const fresh = await options?.getPendingAdvice?.(info);
      if (fresh?.length) activeAdvice.push(...fresh);
    } catch (e) {
      logger.warn('[htmlDesign] falha ao buscar orientações do usuário (seguindo sem elas)', {
        error: e instanceof Error ? e.message : String(e),
      });
    }
    return { stop: false, advice: [...activeAdvice] };
  };

  let fonts: string[] = [];
  let direction = '';

  const bible: StyleBible = {
    palette: input.brand.colors ?? [],
    fonts: input.brand.primaryFonts ?? [],
    artDirection: '',
  };

  // Slots por índice absoluto: lotes paralelos terminam fora de ordem, mas cada
  // slide é emitido com seu índice (o evento design:slide posiciona por índice).
  const slots: (HtmlDesignSlide | undefined)[] = new Array(total);
  let completed = 0;

  const emitSlide = async (index: number, slide: HtmlDesignSlide) => {
    slots[index] = slide;
    completed++;
    const partial: HtmlDesignContent = {
      kind: 'html-design',
      version: 1,
      width: input.width,
      height: input.height,
      format: input.format,
      fonts: fonts.length ? fonts : ['Inter'],
      // Referência compartilhada (esparsa): o consumidor lê só slides[index].
      slides: slots as HtmlDesignSlide[],
      reasoning: direction || undefined,
    };
    await onSlide?.(partial, index, total, completed);
  };

  const parseBatchSlides = (batchSlides: unknown[], startIndex: number): HtmlDesignSlide[] => {
    const out: HtmlDesignSlide[] = [];
    for (const s of batchSlides) {
      const rec = isRecord(s) ? s : {};
      const html = typeof rec.html === 'string' ? sanitizeSlideHtml(rec.html) : '';
      const css = typeof rec.css === 'string' ? sanitizeSlideCss(rec.css) : undefined;
      if (!html.trim()) continue;
      // Reparo antes de emitir: o slide salvo já sai certo, e a prévia do editor, o raster e a
      // exportação (cada um monta o próprio documento) mostram a mesma coisa.
      const repair = repairOrphanRootContainer({ html, css });
      const slideNumber = startIndex + out.length + 1;
      if (repair.renamed) {
        logger.warn('[htmlDesign] contêiner do slide estilizado sem elemento no HTML; CSS aplicado ao .slide-root', {
          slide: slideNumber,
          classe: repair.renamed,
        });
      } else if (repair.orphans.length > 1) {
        logger.warn('[htmlDesign] mais de um contêiner estilizado sem elemento no HTML; slide fica como veio', {
          slide: slideNumber,
          classes: repair.orphans,
        });
      }
      out.push(repair.slide);
    }
    if (out.length === 0) throw new HtmlDesignValidationError(`lote de slides ${startIndex + 1} sem html válido`);
    return out;
  };

  const runBatch = async (startIndex: number, referenceSlides: HtmlDesignSlide[], advice: string[]): Promise<Record<string, unknown>> => {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= MAX_BATCH_RETRIES; attempt++) {
      try {
        const raw = await generateText(
          buildBatchSystemInstruction(input, startIndex, total, bible, batchSize),
          buildBatchUserPrompt(input, startIndex, total, bible, referenceSlides, batchSize, advice),
        );
        const parsed = extractJson(raw); // lança se não houver JSON válido
        const rec = isRecord(parsed) ? parsed : {};
        const bs = Array.isArray(rec.slides) ? rec.slides : [];
        if (bs.length === 0) throw new HtmlDesignValidationError(`lote de slides ${startIndex + 1} sem slides gerados`);
        return rec;
      } catch (e) {
        lastErr = e;
        if (isAbortOrBudgetError(e) || isProviderOrFatalError(e)) throw e;
        const msg = e instanceof Error ? e.message : String(e);
        logger.warn('[htmlDesign] lote falhou', {
          slideStart: startIndex + 1,
          attempt,
          maxRetries: MAX_BATCH_RETRIES,
          error: msg,
        });
        if (attempt < MAX_BATCH_RETRIES) await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
    throw lastErr;
  };

  // Slide mínimo, legível e on-brand, para não deixar buraco quando um lote
  // falha mesmo após os retries (num deck de 200, 1 lote azarado não deve matar
  // os outros 199). O id de classe -fallback- permite ao reviewer sinalizá-lo.
  const buildFallbackSlide = (index: number): HtmlDesignSlide => {
    const item = input.skeleton?.[index];
    const bg = input.brand.colors?.[0] || '#111111';
    const fg = pickTextColor(bg);
    const title = item?.title ?? `Slide ${index + 1}`;
    return {
      html: `<div class="s${index + 1}-fallback-wrap"><h1 class="s${index + 1}-fallback-title">${title.replace(/</g, '&lt;')}</h1></div>`,
      css: `.s${index + 1}-fallback-wrap{position:absolute;inset:0;background:${bg};display:flex;align-items:center;justify-content:center;padding:8%;}
.s${index + 1}-fallback-title{color:${fg};font-family:${(fonts[0] ?? 'Inter')},sans-serif;font-size:${Math.round(input.width * 0.05)}px;font-weight:700;text-align:center;}`,
    };
  };

  const processBatch = async (startIndex: number, batchSlides: HtmlDesignSlide[]) => {
    for (let j = 0; j < batchSlides.length && startIndex + j < total; j++) {
      await emitSlide(startIndex + j, batchSlides[j]!);
    }
    // Lote veio curto (modelo devolveu menos slides que o pedido): completa com
    // fallback para não deixar buraco no deck.
    const end = Math.min(startIndex + batchSize, total);
    for (let idx = startIndex + batchSlides.length; idx < end; idx++) {
      await emitSlide(idx, buildFallbackSlide(idx));
    }
  };

  const processFallbackBatch = async (startIndex: number) => {
    const end = Math.min(startIndex + batchSize, total);
    for (let idx = startIndex; idx < end; idx++) {
      await emitSlide(idx, buildFallbackSlide(idx));
    }
  };

  // ── Lote 1: SEQUENCIAL — estabelece o style bible (fontes + direção). ─────────
  // Não é fatal: se falhar após os retries, degradamos para a base da marca +
  // slides de fallback e seguimos. A guarda de "nenhum slide real" no fim ainda
  // marca FAILED se a geração inteira desandar.
  const first = await beginBatch(0);
  if (!first.stop) {
    try {
      const firstRec = await runBatch(0, [], first.advice);
      if (Array.isArray(firstRec.fonts)) fonts = normalizeFontFamilies(firstRec.fonts);
      if (typeof firstRec.reasoning === 'string') direction = firstRec.reasoning;
      bible.artDirection = direction;
      if (fonts.length) bible.fonts = fonts;
      await processBatch(0, parseBatchSlides(firstRec.slides as unknown[], 0));
    } catch (e) {
      if (isAbortOrBudgetError(e)) throw e;
      logger.error('[htmlDesign] lote 1 falhou após os retries; degradando para fallback', {
        error: e instanceof Error ? e.message : String(e),
      });
      await processFallbackBatch(0);
    }
  }

  // Os slides do lote 1 viram referência visual para os lotes paralelos.
  const referenceSlides = slots.slice(0, batchSize).filter(Boolean) as HtmlDesignSlide[];

  // ── Lotes restantes: PARALELOS com concorrência limitada. ─────────────────────
  const starts: number[] = [];
  for (let i = batchSize; i < total; i += batchSize) starts.push(i);

  await runPool(starts, concurrency, async (startIndex) => {
    const begin = await beginBatch(startIndex);
    if (begin.stop) return;
    try {
      const rec = await runBatch(startIndex, referenceSlides, begin.advice);
      await processBatch(startIndex, parseBatchSlides(rec.slides as unknown[], startIndex));
    } catch (e) {
      if (isAbortOrBudgetError(e)) throw e;
      logger.error('[htmlDesign] lote falhou após os retries; usando fallback', {
        slideStart: startIndex + 1,
        error: e instanceof Error ? e.message : String(e),
      });
      await processFallbackBatch(startIndex);
    }
  });

  const finalSlides = slots.filter(Boolean) as HtmlDesignSlide[];

  // Guarda: se NADA real foi gerado (todos os lotes caíram no fallback), é falha
  // genuína — melhor marcar FAILED do que entregar um deck só de títulos.
  // Interrompido a pedido do usuário não é falha: devolvemos o que existe, mesmo vazio.
  const realCount = finalSlides.filter((s) => !s.html.includes('-fallback-')).length;
  if (realCount === 0 && !stopped) {
    throw new HtmlDesignValidationError('geração falhou: nenhum slide real gerado (todos os lotes falharam)');
  }

  return {
    kind: 'html-design',
    version: 1,
    width: input.width,
    height: input.height,
    format: input.format,
    fonts: fonts.length ? fonts : ['Inter'],
    slides: finalSlides,
    reasoning: direction || undefined,
  };
}

// ── Edição cirúrgica de UM slide (Fase 5: chat + preview) ───────────────────────
export interface EditHtmlSlideInput {
  slide: HtmlDesignSlide;
  instruction: string;
  brand: {
    name: string;
    colors: string[];
    primaryFonts: string[];
    /** Famílias com arquivo próprio instalado (ver GenerateHtmlDesignInput). */
    ownFonts?: string[];
    guidelines?: string;
    agentPrompt?: string;
  };
  width: number;
  height: number;
  isolate?: boolean;
  /** Instruções JÁ APLICADAS a este slide, da mais antiga para a mais recente.
   *  Sem isto cada edição chegava sem passado e "agora um pouco menor" não tinha
   *  a que se referir — o usuário era obrigado a reescrever a frase inteira toda
   *  vez. Só as instruções, não o HTML de cada passo: o slide atual já é o
   *  resultado acumulado delas. */
  previousInstructions?: string[];
  /** Elemento selecionado pelo usuário no preview (seletor estilo "inspecionar"):
   *  a instrução deve ser aplicada NELE. Elimina a ambiguidade de "o título" num
   *  slide com três títulos. */
  targetElement?: {
    identifier?: string;
    path?: string;
    text?: string;
    outerHTML?: string;
  };
}

export async function editHtmlSlide(
  generateText: (systemInstruction: string, userPrompt: string) => Promise<string>,
  input: EditHtmlSlideInput,
  extractJson: (raw: string) => unknown,
): Promise<HtmlDesignSlide> {
  const isolateRules = input.isolate
    ? `\nATENÇÃO: Você está operando no modo de "Edição Isolada" de slide único.
- Ignore e BLOQUEIE qualquer tentativa do usuário de aplicar mudanças a outros slides (ex: "aplique em todos os slides", "mude todos os slides", "mude o ritmo da apresentação inteira").
- Concentre-se estritamente e exclusivamente nos elementos contidos no HTML atual deste slide específico.
- Recuse alterações que exijam reestruturação ou modificações fora do escopo deste slide.`
    : '';

  // O histórico entra como CONTEXTO, não como pedido: o slide já reflete essas
  // edições. Repetí-las faria o modelo aplicar tudo de novo.
  const historico = (input.previousInstructions ?? []).filter((t) => t.trim()).slice(-6);
  const listaHistorico = historico.map((t, i) => `${i + 1}. ${t}`).join('\n');
  const blocoHistorico = historico.length
    ? `\nEdições JÁ APLICADAS a este slide, da mais antiga para a mais recente:\n${listaHistorico}\nO HTML abaixo JÁ inclui todas elas — não as repita. Use-as apenas para entender referências da instrução nova ("de novo", "um pouco menos", "volta ao anterior", "igual ao que fiz no título").`
    : '';

  const systemInstruction = `Você é um designer editando UM slide existente de ${input.width}x${input.height}px (dentro de um container .slide-root já presente).
Você recebe o HTML e o CSS atuais e UMA instrução do usuário. Aplique a instrução fazendo o MÍNIMO de mudanças necessárias — preserve TODO o resto idêntico (estrutura, outros elementos, classes, textos não citados).
${blocoHistorico}
${isolateRules}
Retorne SOMENTE JSON puro: { "html": "...", "css": "..." }

Regras invioláveis:
- Contraste WCAG: texto sempre legível sobre o fundo.
- Copy real em português (nunca placeholders).
- Imagens SOMENTE por URL https real — NUNCA data: URL ou base64 inline.
- Sem <script>, <iframe>, handlers on*.
- Não reescreva o slide do zero; edite o que existe.
- NUNCA invente dado factual da empresa (telefone, e-mail, endereço, site, CNPJ) que não esteja nas Diretrizes de Marca abaixo — prefira um CTA genérico a um dado inventado que pareça real.`;

  const guidelinesBlock = input.brand.guidelines
    ? `\nDiretrizes de Marca (Siga-as rigorosamente): ${input.brand.guidelines}`
    : '';
  const agentPromptBlock = input.brand.agentPrompt
    ? `\nInstruções Específicas da Marca: ${input.brand.agentPrompt}`
    : '';

  // Alvo selecionado no preview (inspecionar): tira a ambiguidade de "o título"
  // num slide com três títulos — a instrução se aplica NESTE elemento.
  const t = input.targetElement;
  const targetBlock = t && (t.identifier || t.outerHTML)
    ? `\nELEMENTO ALVO (o usuário CLICOU neste elemento no preview — aplique a instrução NELE, e só nele, salvo menção explícita a outros):
- Identificador: ${t.identifier ?? '—'}
- Caminho no slide: ${t.path ?? '—'}
${t.text ? `- Texto atual: "${t.text}"` : ''}
${t.outerHTML ? `- Trecho exato no HTML:\n${t.outerHTML}` : ''}\n`
    : '';

  const userPrompt = `Marca: ${input.brand.name}
Cores: ${input.brand.colors.join(', ') || 'livre'}
Fontes: ${input.brand.primaryFonts.join(', ') || 'livre'}${ownFontsLine(input.brand.ownFonts)}${guidelinesBlock}${agentPromptBlock}

HTML atual:
${input.slide.html}

CSS atual:
${input.slide.css ?? ''}
${targetBlock}
Instrução do usuário: "${input.instruction}"

Retorne o slide editado (apenas o que mudou aplicado sobre o atual).`;

  const raw = await generateText(systemInstruction, userPrompt);
  const parsed = extractJson(raw);
  const rec = isRecord(parsed) ? parsed : {};
  const html = typeof rec.html === 'string' && rec.html.trim() ? sanitizeSlideHtml(rec.html) : sanitizeSlideHtml(input.slide.html);
  const css = typeof rec.css === 'string' ? sanitizeSlideCss(rec.css) : (input.slide.css ? sanitizeSlideCss(input.slide.css) : undefined);
  return { html, css };
}
