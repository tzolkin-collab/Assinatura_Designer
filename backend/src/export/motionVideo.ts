// Vídeo MP4 da peça em movimento, feito no servidor.
//
// O navegador da pessoa já exporta um WebM gravando a tela, mas o resultado depende da máquina
// (quadro pulado quando ela está ocupada) e o WebM não entra direto em Instagram e WhatsApp.
// Aqui o MESMO runtime que toca a apresentação ao vivo abre num chromium sem tela, em "modo
// vídeo": cada clique acontece sozinho numa linha do tempo, e nós pedimos quadro a quadro o
// instante exato (window.__motion.seek). O relógio não corre, então a mesma peça gera sempre o
// mesmo vídeo. Os quadros vão direto para o ffmpeg.
//
// Peça sem roteiro de movimento também vira vídeo: os slides passam com a transição padrão.

import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import puppeteer from 'puppeteer';
import { config } from '../config.js';
import { createError } from '../middleware/errorHandler.js';
import { fontFaceCss, type FontFaceCss } from '../brand/customFonts.js';
import { googleFontHrefs, normalizeFontFamilies, sanitizeSlideCss, sanitizeSlideHtml } from '../design/htmlDesign.js';
import { liveSlideSchema, sanitizeLiveCss, type LiveSlide } from '../design/liveDeck.js';

export const MOTION_VIDEO_FPS = 30;
/** Teto do vídeo. Acima disso o render levaria dezenas de minutos e o arquivo não serve para rede social. */
export const MOTION_VIDEO_MAX_SECONDS = 300;

const GSAP_FILE = 'gsap-3.15.1.min.js';
const RUNTIME_FILE = 'runtime.js';

export interface MotionDeckSource {
  width: number;
  height: number;
  fonts: unknown;
  slides: Array<{ html: string; css?: string }>;
  /** `content.live` como está no banco: é validado de novo aqui antes de ir para a página. */
  live?: unknown;
}

/** Roteiro pronto para o runtime: um item por slide; o que não passa na validação vira slide sem movimento. */
export function liveForRender(raw: unknown, slideCount: number): { slides: LiveSlide[] } {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as { slides?: unknown }).slides)
    ? (raw as { slides: unknown[] }).slides
    : [];
  const slides: LiveSlide[] = [];
  for (let i = 0; i < slideCount; i++) {
    const parsed = liveSlideSchema.safeParse(list[i] ?? {});
    if (!parsed.success) {
      slides.push({});
      continue;
    }
    const s = parsed.data;
    slides.push(typeof s.css === 'string' ? { ...s, css: sanitizeLiveCss(s.css) } : s);
  }
  return { slides };
}

const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);
/** JSON dentro de <script>: nada nele pode fechar a tag nem quebrar a linha do parser. */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .split(LS).join('\\u2028')
    .split(PS).join('\\u2029');
}
const inlineScript = (src: string) => src.replace(/<\/script/gi, '<\\/script');

/**
 * O documento do vídeo: igual ao do player ao vivo do frontend (lib/live-deck/document.ts), com
 * `render` ligado e o palco no tamanho exato do canvas.
 */
export function buildMotionDocument(opts: {
  source: MotionDeckSource;
  fontFaces?: FontFaceCss[];
  gsapSrc: string;
  runtimeSrc: string;
  hold?: number;
  lastHold?: number;
}): string {
  const { source, fontFaces = [], gsapSrc, runtimeSrc } = opts;
  const own = new Set(fontFaces.map((f) => f.family.trim().toLowerCase()));
  const remote = normalizeFontFamilies(source.fonts).filter((f) => !own.has(f.toLowerCase()));
  const links = remote.length > 0 || own.size === 0 ? googleFontHrefs(remote.length > 0 ? remote : source.fonts) : [];
  const payload = {
    width: source.width,
    height: source.height,
    render: { hold: opts.hold, lastHold: opts.lastHold },
    live: liveForRender(source.live, source.slides.length),
    slides: source.slides.map((s) => ({ html: sanitizeSlideHtml(s.html ?? ''), css: sanitizeSlideCss(s.css ?? '') })),
  };
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>video</title>
${links.map((href) => `<link href="${href.replace(/"/g, '&quot;')}" rel="stylesheet">`).join('\n')}
<style>${fontFaceCss(fontFaces)}
*{margin:0;padding:0;box-sizing:border-box;}
html,body{width:100%;height:100%;background:#000;overflow:hidden;}
#stage{position:fixed;left:50%;top:50%;overflow:hidden;transform-origin:50% 50%;}
.slide{position:absolute;inset:0;visibility:hidden;}
.slide.on{visibility:visible;}
#black{display:none;}
</style></head><body>
<div id="stage"></div><div id="black"></div>
<script type="application/json" id="deck-data">${jsonForScript(payload)}</script>
<script>${inlineScript(gsapSrc)}</script>
<script>${inlineScript(runtimeSrc)}</script>
</body></html>`;
}

/** De onde vêm o GSAP e o runtime: os mesmos arquivos que o frontend serve em /live-deck/. */
function liveDeckAssetsBase(): string {
  const base = config.liveDeckAssetsUrl || config.corsOrigin.split(',')[0]!.trim();
  return `${base.replace(/\/+$/, '')}/live-deck`;
}

let scriptsPromise: Promise<{ gsapSrc: string; runtimeSrc: string }> | null = null;
export function loadLiveScripts(): Promise<{ gsapSrc: string; runtimeSrc: string }> {
  scriptsPromise ??= (async () => {
    const base = liveDeckAssetsBase();
    const get = async (file: string) => {
      const r = await fetch(`${base}/${file}`);
      if (!r.ok) throw new Error(`${base}/${file} respondeu ${r.status}`);
      return r.text();
    };
    const [gsapSrc, runtimeSrc] = await Promise.all([get(GSAP_FILE), get(RUNTIME_FILE)]);
    if (!runtimeSrc.includes('__motion')) {
      throw new Error('o runtime publicado no frontend ainda não tem o modo vídeo');
    }
    return { gsapSrc, runtimeSrc };
  })().catch((err) => {
    scriptsPromise = null; // deixa tentar de novo no próximo pedido
    throw createError(503, `Não consegui carregar o player de movimento para gerar o vídeo (${(err as Error).message}).`);
  });
  return scriptsPromise;
}

export interface MotionVideoInfo {
  duration: number;
  frames: number;
  width: number;
  height: number;
}

/**
 * Grava o documento como MP4 (H.264, yuv420p, faixa de vídeo bt709: o que Instagram, WhatsApp e
 * players esperam). `onProgress` recebe quadros gravados / total.
 */
export async function renderMotionMp4(
  html: string,
  opts: { width: number; height: number; outPath: string; fps?: number; onProgress?: (done: number, total: number) => Promise<void> | void },
): Promise<MotionVideoInfo> {
  const fps = opts.fps ?? MOTION_VIDEO_FPS;
  const width = Math.round(opts.width);
  const height = Math.round(opts.height);
  const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--hide-scrollbars', '--force-color-profile=srgb'] });
  let ffmpeg: ReturnType<typeof spawn> | null = null;
  try {
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: 'load', timeout: 60_000 });
    await page.waitForSelector('html[data-motion-ready="1"]', { timeout: 60_000 });
    const duration = await page.evaluate(() => (window as unknown as { __motion?: { duration: number } }).__motion?.duration ?? 0);
    if (!(duration > 0)) throw createError(500, 'A peça não informou a duração do movimento.');
    if (duration > MOTION_VIDEO_MAX_SECONDS) {
      throw createError(
        400,
        `Este vídeo teria ${Math.round(duration / 60)} minutos; o limite é ${MOTION_VIDEO_MAX_SECONDS / 60}. Divida a peça ou exporte menos slides.`,
      );
    }
    const total = Math.ceil(duration * fps);

    const args = [
      '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(fps),
      // Dimensões pares são exigência do H.264; os quadros chegam em faixa completa (JPEG) e saem em faixa de vídeo.
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=pc:out_range=tv,format=yuv420p',
      '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-movflags', '+faststart', opts.outPath,
    ];
    const proc = spawn(config.ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    ffmpeg = proc;
    let stderr = '';
    proc.stderr!.on('data', (d: Buffer) => { stderr = (stderr + d.toString()).slice(-2000); });
    const terminou = new Promise<void>((resolve, reject) => {
      proc.on('error', (e) => reject(createError(503, `O servidor não tem ffmpeg para gerar o vídeo (${e.message}).`)));
      proc.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg saiu com código ${code}: ${stderr.trim()}`))));
    });
    // Se o ffmpeg cair no meio, a escrita no stdin falha: quem decide o erro é `terminou`.
    proc.stdin!.on('error', () => {});
    let falhou: unknown = null;
    terminou.catch((e) => { falhou = e; });

    for (let i = 0; i < total; i += 1) {
      if (falhou) break;
      const t = Math.min(i / fps, duration);
      await page.evaluate(
        (tempo) =>
          new Promise<void>((pronto) => {
            (window as unknown as { __motion: { seek(t: number): void } }).__motion.seek(tempo);
            // dois quadros do navegador: um para aplicar o instante, outro para garantir a pintura
            requestAnimationFrame(() => requestAnimationFrame(() => pronto()));
          }),
        t,
      );
      const quadro = await page.screenshot({ type: 'jpeg', quality: 95, clip: { x: 0, y: 0, width, height } });
      if (!proc.stdin!.write(quadro)) await new Promise((r) => proc.stdin!.once('drain', r));
      if ((i + 1) % fps === 0 || i + 1 === total) await opts.onProgress?.(i + 1, total);
    }
    proc.stdin!.end();
    await terminou;
    return { duration, frames: total, width, height };
  } catch (err) {
    if (ffmpeg && !ffmpeg.killed) ffmpeg.kill();
    throw err;
  } finally {
    await browser.close().catch(() => {});
  }
}

/** Gera o MP4 num arquivo temporário e devolve o caminho. Quem chama sobe o arquivo e apaga. */
export async function exportarMp4Arquivo(
  source: MotionDeckSource,
  fontFaces: FontFaceCss[],
  onProgress?: (done: number, total: number) => Promise<void> | void,
): Promise<{ tmpPath: string; info: MotionVideoInfo }> {
  const scripts = await loadLiveScripts();
  const html = buildMotionDocument({ source, fontFaces, ...scripts });
  const tmpPath = path.join(os.tmpdir(), `assinatura-export-${randomUUID()}.mp4`);
  try {
    const info = await renderMotionMp4(html, { width: source.width, height: source.height, outPath: tmpPath, onProgress });
    return { tmpPath, info };
  } catch (err) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw err;
  }
}
