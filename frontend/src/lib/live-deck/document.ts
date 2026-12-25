import { fontFaceCss, parseFontRefs, remoteFontHrefs } from '@/lib/design/fontFamilies';
import type { LiveDeck } from './spec';

export interface LiveDeckSource {
  width: number;
  height: number;
  fonts: unknown;
  fontFaces?: unknown;
  slides: Array<{ html: string; css?: string }>;
}

/** JSON dentro de <script>: nada nele pode fechar a tag nem quebrar a linha do parser. */
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .split(LS).join('\\u2028')
    .split(PS).join('\\u2029');
}

/** Código de terceiros embutido em <script>: só garante que não feche a tag antes da hora. */
function inlineScript(src: string): string {
  return src.replace(/<\/script/gi, '<\\/script');
}

/**
 * Documento único do iframe ao vivo: todos os slides no mesmo palco (é o que deixa um
 * elemento atravessar de um slide para o outro), o GSAP e o runtime embutidos, e os slides
 * e o roteiro como JSON. O HTML dos slides já deve chegar sanitizado (sem script).
 */
export function buildLiveDeckDocument(opts: {
  source: LiveDeckSource;
  live: LiveDeck;
  sanitize: (s: string) => string;
  gsapSrc: string;
  runtimeSrc: string;
  apiBase: string;
  start?: number;
  title?: string;
  /** Fontes próprias já baixadas (assetId → data:). O iframe de origem opaca não busca sozinho. */
  fontData?: Record<string, string>;
}): string {
  const { source, live, sanitize, gsapSrc, runtimeSrc, apiBase, start, title, fontData } = opts;
  const own = parseFontRefs(source.fontFaces);
  const links = remoteFontHrefs(source.fonts, own)
    .map((href) => `<link href="${href.replace(/"/g, '&quot;')}" rel="stylesheet">`)
    .join('\n');
  const payload = {
    width: source.width,
    height: source.height,
    start,
    live,
    slides: source.slides.map((s) => ({ html: sanitize(s.html ?? ''), css: sanitize(s.css ?? '') })),
  };
  const safeTitle = (title ?? 'Apresentação').replace(/[<>&"]/g, '');
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${safeTitle}</title>
${links}
<style>${fontFaceCss(own, apiBase, (r) => fontData?.[r.assetId])}
*{margin:0;padding:0;box-sizing:border-box;}
html,body{width:100%;height:100%;background:#000;overflow:hidden;}
body.idle{cursor:none;}
#stage{position:fixed;left:50%;top:50%;overflow:hidden;transform-origin:50% 50%;opacity:0;transition:opacity .4s;}
body.ready #stage{opacity:1;}
.slide{position:absolute;inset:0;visibility:hidden;}
.slide.on{visibility:visible;}
#black{position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;z-index:10;}
@media (prefers-reduced-motion: reduce){#stage{transition:none;}}
</style></head><body>
<div id="stage"></div><div id="black"></div>
<script type="application/json" id="deck-data">${jsonForScript(payload)}</script>
<script>${inlineScript(gsapSrc)}</script>
<script>${inlineScript(runtimeSrc)}</script>
</body></html>`;
}
