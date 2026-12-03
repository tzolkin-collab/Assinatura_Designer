// Render fiel de HTML/CSS para PNG usando chromium headless (Puppeteer Cluster).
// É o que torna o crítico confiável: ele vê EXATAMENTE o que o CSS produz —
// flexbox, gradientes, fontes, sombras — em vez de uma aproximação.

import { Cluster } from 'puppeteer-cluster';
import sharp from 'sharp';
import fs from 'node:fs';
import os from 'os';
import { config } from '../config.js';
import { logger } from '../infra/logger.js';

export interface HtmlRasterOptions {
  width: number;
  height: number;
  // Maior dimensão do PNG final (downscale para o crítico economizar token). 0 = full.
  maxDim?: number;
}

interface TaskData {
  html: string;
  opts: HtmlRasterOptions;
  // PNG é o padrão (crítico visual, export de slide, Canva). O PDF sai do MESMO
  // documento e do mesmo chromium — a diferença é só o modo de captura, e é ela
  // que decide se o texto do deck vira pixel (screenshot) ou continua texto
  // vetorial, selecionável e nítido em qualquer zoom (print).
  // O modo 'scan' não captura imagem: executa `script` na página (depois do
  // layout e das webfonts) e devolve o resultado como JSON — é a base do export
  // PPTX editável (geometria pós-layout real, medida pelo próprio chromium).
  // O modo 'scanshot' faz as duas coisas na MESMA página: executa o script
  // (que pode alterar o DOM, ex.: esconder os textos) e ENTÃO tira o
  // screenshot — é a base do PPTX híbrido (fundo raster + texto nativo).
  mode?: 'png' | 'pdf' | 'scan' | 'scanshot';
  script?: string;
}

let clusterPromise: Promise<Cluster<TaskData, Buffer>> | null = null;

/** ~350MB por contexto de render, com folga para o Node e o Postgres client. */
const MB_POR_TAREFA = 350;

/**
 * Lê o limite real de RAM do container (cgroup v2 ou v1) para não superestimar memória
 * no host físico dentro de Docker/Kubernetes/Easypanel.
 */
function resolveMemoryMb(): number {
  const hostMb = os.totalmem() / 1024 / 1024;
  for (const cgroupPath of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    try {
      const raw = fs.readFileSync(cgroupPath, 'utf8').trim();
      if (!raw || raw === 'max') continue;
      const bytes = Number(raw);
      if (Number.isFinite(bytes) && bytes > 0) {
        const mb = bytes / 1024 / 1024;
        if (mb < hostMb) return mb;
      }
    } catch {
      // Sem cgroup (Windows/dev local): usa a RAM da máquina.
    }
  }
  return hostMb;
}

/**
 * Quantas rasterizações simultâneas a máquina aguenta. `RASTER_CONCURRENCY` manda;
 * sem ele, o limite sai da memória livre (não da CPU) porque é RAM que falta primeiro.
 */
function resolveRasterConcurrency(): number {
  const configurado = config.rasterConcurrency;
  if (Number.isFinite(configurado) && configurado > 0) return configurado;

  const memoriaMb = resolveMemoryMb();
  const porMemoria = Math.floor((memoriaMb * 0.5) / MB_POR_TAREFA); // metade da RAM, no máximo
  const porCpu = Math.max(1, os.cpus().length);

  return Math.max(1, Math.min(4, porCpu, porMemoria));
}

async function getCluster(): Promise<Cluster<TaskData, Buffer>> {
  if (!clusterPromise) {
    clusterPromise = (async () => {
      try {
        const maxConcurrency = resolveRasterConcurrency();

        logger.info('Subindo o cluster de rasterização', {
          maxConcurrency,
          cpus: os.cpus().length,
          totalMemMb: Math.round(resolveMemoryMb()),
        });

        const c = await Cluster.launch({
          concurrency: Cluster.CONCURRENCY_CONTEXT,
          maxConcurrency,
          retryLimit: 3,
          // Uma página travada segurava um slot para sempre; com timeout ela morre e o
          // slot volta. O render de um slide não passa de poucos segundos.
          timeout: 60_000,
          puppeteerOptions: {
            headless: true,
            args: [
              '--no-sandbox',
              '--disable-dev-shm-usage',
              '--disable-setuid-sandbox',
              '--disable-gpu',
              // Sem isto o chromium mantém vivas as abas em segundo plano de decks longos.
              '--js-flags=--max-old-space-size=512',
            ],
          },
        });

        // Define a tarefa padrão do cluster
        await c.task(async ({ page, data }) => {
          const { html, opts, mode = 'png', script } = data;
          const { width, height, maxDim = 768 } = opts;

          // Configura viewport
          await page.setViewport({ width, height, deviceScaleFactor: 1 });

          // Carrega o conteúdo HTML
          await page.setContent(html, { waitUntil: 'load', timeout: 15000 });

          // Espera as webfonts carregarem para não rasterizar com fonte de fallback.
          await page.evaluate(() => {
            const d = (globalThis as unknown as { document?: { fonts?: { ready?: Promise<unknown> } } }).document;
            return d?.fonts?.ready ?? null;
          }).catch(() => {});

          // Pequena pausa para garantir a correta renderização final
          await new Promise((resolve) => setTimeout(resolve, 200));

          if (mode === 'scan') {
            const result = await page.evaluate(script ?? 'null');
            return Buffer.from(JSON.stringify(result ?? null), 'utf8');
          }

          if (mode === 'scanshot') {
            const result = await page.evaluate(script ?? 'null');
            const shot = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height } });
            return Buffer.from(
              JSON.stringify({ scan: result ?? null, png: (shot as Buffer).toString('base64') }),
              'utf8',
            );
          }

          if (mode === 'pdf') {
            // Uma página do tamanho exato do slide, sem margem: o PDF sai na mesma
            // proporção do canvas. `printBackground` é obrigatório — sem ele o
            // chromium descarta fundo/gradiente e o slide sai branco.
            const pdf = await page.pdf({
              width: `${width}px`,
              height: `${height}px`,
              printBackground: true,
              pageRanges: '1',
              margin: { top: '0', right: '0', bottom: '0', left: '0' },
            });
            return Buffer.from(pdf);
          }

          // Tira o screenshot do slide
          const raw = await page.screenshot({
            type: 'png',
            clip: { x: 0, y: 0, width, height },
          });

          // Retorna a imagem bruta se não houver necessidade de downscale
          if (!maxDim) return raw as Buffer;

          // Faz o resize para otimizar tamanho/banda
          return sharp(raw as Buffer)
            .resize({ width: maxDim, height: maxDim, fit: 'inside', withoutEnlargement: true })
            .png()
            .toBuffer();
        });

        return c;
      } catch (err) {
        // Evita envenenar `clusterPromise` com uma falha transitória de boot.
        clusterPromise = null;
        throw err;
      }
    })();
  }
  return clusterPromise;
}

/**
 * Fecha o cluster Puppeteer de forma limpa (chamado pelo shutdown unificado).
 */
export async function closeBrowser(): Promise<void> {
  if (clusterPromise) {
    try {
      const c = await clusterPromise;
      await c.close();
    } finally {
      clusterPromise = null;
    }
  }
}
process.on('SIGINT', () => {
  closeBrowser().catch((err) => logger.error('Erro ao fechar o cluster Puppeteer no SIGINT', { error: (err as Error).message }));
});

/**
 * Renderiza um documento HTML/CSS completo para um buffer PNG.
 */
export async function renderHtmlToPng(html: string, opts: HtmlRasterOptions): Promise<Buffer> {
  const cluster = await getCluster();
  return await cluster.execute({ html, opts });
}

/**
 * Renderiza um documento HTML/CSS completo para uma string base64 PNG.
 */
export async function renderHtmlToBase64(html: string, opts: HtmlRasterOptions): Promise<string> {
  const buf = await renderHtmlToPng(html, opts);
  return buf.toString('base64');
}

/**
 * Renderiza um documento HTML/CSS completo para um PDF de UMA página, do tamanho
 * do slide. O merge das páginas num deck fica em `deckExport.ts`.
 */
export async function renderHtmlToPdf(html: string, opts: HtmlRasterOptions): Promise<Buffer> {
  const cluster = await getCluster();
  return await cluster.execute({ html, opts, mode: 'pdf' });
}

/**
 * Carrega o documento no chromium (mesma espera de fontes do render) e executa
 * `script` na página, devolvendo o resultado JSON-serializável. É como o export
 * PPTX lê a geometria REAL pós-layout (getBoundingClientRect/getComputedStyle),
 * em vez de confiar em coordenadas declaradas.
 */
export async function scanHtmlLayout<T>(html: string, opts: HtmlRasterOptions, script: string): Promise<T> {
  const cluster = await getCluster();
  const buf = await cluster.execute({ html, opts, mode: 'scan', script });
  return JSON.parse(buf.toString('utf8')) as T;
}

/**
 * Scan + screenshot na MESMA página: o script mede (e pode alterar o DOM — ex.:
 * tornar os textos transparentes) e o screenshot captura o resultado. Base do
 * PPTX híbrido: fundo com fidelidade de pixel + caixas de texto nativas por cima.
 */
export async function scanAndShoot<T>(
  html: string,
  opts: HtmlRasterOptions,
  script: string,
): Promise<{ scan: T; png: Buffer }> {
  const cluster = await getCluster();
  const buf = await cluster.execute({ html, opts, mode: 'scanshot', script });
  const parsed = JSON.parse(buf.toString('utf8')) as { scan: T; png: string };
  return { scan: parsed.scan, png: Buffer.from(parsed.png, 'base64') };
}
