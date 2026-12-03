#!/usr/bin/env node
// Renderiza uma peça em movimento como MP4, quadro a quadro.
//
// Como funciona: abre a página num Chromium sem tela, no tamanho exato do canvas, e NÃO deixa a
// animação correr no relógio. Para cada quadro pede o instante exato (window.__motion.seek(t)),
// espera o navegador pintar e fotografa. Os quadros vão direto para o ffmpeg. O resultado é
// determinístico: a mesma peça gera o mesmo vídeo, sem quadro pulado por máquina lenta.
//
// Contrato com a página (qualquer peça que cumpra isto vira vídeo):
//   - <html data-motion-ready="1"> quando fontes, imagens e o roteiro estão prontos;
//   - window.__motion = { duration, width, height, seek(t) }.
//
// Uso (a partir de backend/):
//   node scripts/renderMotionVideo.mjs --url "http://localhost:3001/_story-preview/index.html?render=1" --out story.mp4
// Opções: --fps 30 · --audio narracao.mp3 (mixa a trilha e corta no fim do vídeo) · --crf 17
//         --cookie nome=valor (cookie de sessão para páginas atrás do login; local, nunca em log)
//
// Precisa de ffmpeg no PATH. Só lê a página: não grava nada no banco.

import { spawn } from 'node:child_process';
import path from 'node:path';
import process from 'node:process';
import puppeteer from 'puppeteer';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const url = arg('url');
const out = path.resolve(arg('out', 'motion.mp4'));
const fps = Number(arg('fps', '30'));
const crf = arg('crf', '17');
const audio = arg('audio');
const cookie = arg('cookie');

if (!url) {
  console.error('Faltou --url. Exemplo: --url "http://localhost:3001/_story-preview/index.html?render=1"');
  process.exit(1);
}
if (!Number.isFinite(fps) || fps < 1 || fps > 60) {
  console.error('--fps precisa ficar entre 1 e 60.');
  process.exit(1);
}

const browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox', '--hide-scrollbars', '--force-color-profile=srgb'] });
let ffmpeg;
try {
  const page = await browser.newPage();
  if (cookie) {
    const [name, ...rest] = cookie.split('=');
    const { hostname } = new URL(url);
    await page.setCookie({ name, value: rest.join('='), domain: hostname, path: '/' });
  }

  // Primeira visita só para descobrir o tamanho do canvas; a segunda já abre no tamanho certo.
  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  await page.goto(url, { waitUntil: 'networkidle0', timeout: 60_000 });
  await page.waitForSelector('html[data-motion-ready="1"]', { timeout: 60_000 });
  const info = await page.evaluate(() => {
    const m = window.__motion;
    return m ? { duration: m.duration, width: m.width, height: m.height } : null;
  });
  if (!info || !(info.duration > 0)) throw new Error('A página não expôs window.__motion com duração.');

  const width = Math.round(info.width || 1080);
  const height = Math.round(info.height || 1920);
  if (width !== 1080 || height !== 1920) {
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.reload({ waitUntil: 'networkidle0' });
    await page.waitForSelector('html[data-motion-ready="1"]', { timeout: 60_000 });
  }

  const total = Math.ceil(info.duration * fps);
  console.log(`Canvas ${width}x${height} · ${info.duration.toFixed(2)} s · ${fps} fps · ${total} quadros`);

  const ffArgs = ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-'];
  if (audio) ffArgs.push('-i', path.resolve(audio));
  ffArgs.push('-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-r', String(fps));
  // Dimensões pares são exigência do H.264 em yuv420p. Os quadros chegam em faixa completa (JPEG):
  // converte para a faixa de vídeo (bt709), que é o que Instagram, WhatsApp e players esperam. Sem
  // isso o arquivo sai como yuvj420p e alguns aparelhos mostram o preto lavado.
  ffArgs.push('-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2:in_range=pc:out_range=tv,format=yuv420p');
  ffArgs.push('-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709');
  if (audio) ffArgs.push('-c:a', 'aac', '-b:a', '192k', '-shortest');
  ffArgs.push('-movflags', '+faststart', out);

  ffmpeg = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'inherit', 'inherit'] });
  const terminou = new Promise((resolve, reject) => {
    ffmpeg.on('error', (e) => reject(new Error(`Não consegui iniciar o ffmpeg (${e.message}). Ele está no PATH?`)));
    ffmpeg.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg saiu com código ${code}`))));
  });

  const inicio = Date.now();
  for (let i = 0; i < total; i += 1) {
    const t = Math.min(i / fps, info.duration);
    await page.evaluate(
      (tempo) =>
        new Promise((pronto) => {
          window.__motion.seek(tempo);
          // dois quadros do navegador: um para aplicar o instante, outro para garantir a pintura
          requestAnimationFrame(() => requestAnimationFrame(() => pronto()));
        }),
      t,
    );
    const quadro = await page.screenshot({ type: 'jpeg', quality: 95, clip: { x: 0, y: 0, width, height } });
    if (!ffmpeg.stdin.write(quadro)) await new Promise((r) => ffmpeg.stdin.once('drain', r));
    if ((i + 1) % 90 === 0 || i + 1 === total) {
      const seg = ((Date.now() - inicio) / 1000).toFixed(0);
      console.log(`  ${i + 1}/${total} quadros (${seg} s)`);
    }
  }
  ffmpeg.stdin.end();
  await terminou;
  console.log(`Pronto: ${out}`);
} catch (err) {
  if (ffmpeg && !ffmpeg.killed) ffmpeg.kill();
  console.error(`Falhou: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await browser.close();
}
