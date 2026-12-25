'use client';

import { API_BASE } from '@/lib/api/client';
import { getAuthToken } from '@/lib/api/authSession';
import type { HtmlDesignPostContent } from '@/types';
import { computeCompositionTimeline } from './engines/remotionTimeline';
import { DEFAULT_PRESENTATION_MOTION, resolveSlideMotion, type DeckMotionConfig } from './types';

export interface VideoExportProgress {
  phase: 'fetching' | 'rendering';
  done: number;
  total: number;
}

export interface ExportAnimatedDeckOptions {
  postId: string;
  content: HtmlDesignPostContent;
  motion?: DeckMotionConfig | null;
  fileNameBase?: string;
  onProgress?: (p: VideoExportProgress) => void;
  signal?: AbortSignal;
}

function pickWebmMimeType(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return null;
}

function easeOutCubic(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 3);
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Falha ao decodificar imagem rasterizada do slide.'));
    };
    img.src = url;
  });
}

function drawFrameTransition(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  currentImg: HTMLImageElement,
  prevImg: HTMLImageElement | null,
  localFrame: number,
  totalFrames: number,
  transitionFrames: number,
  transition: DeckMotionConfig['transition'],
  cinematicZoom: boolean,
): void {
  ctx.fillStyle = '#0b0b0c';
  ctx.fillRect(0, 0, width, height);

  const rawEnter = transition === 'none' || transitionFrames <= 0
    ? 1
    : Math.min(1, localFrame / transitionFrames);
  const enter = easeOutCubic(rawEnter);
  const lifeProgress = totalFrames > 1 ? localFrame / (totalFrames - 1) : 1;
  const zoomFactor = cinematicZoom ? 1 + 0.025 * lifeProgress : 1;

  if (prevImg && enter < 1 && transition !== 'none') {
    ctx.save();
    if (transition === 'fade') {
      ctx.globalAlpha = 1 - enter;
      ctx.drawImage(prevImg, 0, 0, width, height);
    } else if (transition === 'slide' || transition === 'deck-spring') {
      const offset = -width * enter * 0.25;
      ctx.globalAlpha = 1 - enter * 0.7;
      ctx.drawImage(prevImg, offset, 0, width, height);
    } else {
      ctx.globalAlpha = 1 - enter * 0.8;
      ctx.drawImage(prevImg, 0, 0, width, height);
    }
    ctx.restore();
  }

  ctx.save();
  if (transition === 'fade') {
    ctx.globalAlpha = enter;
  } else if (transition === 'slide' || transition === 'deck-spring') {
    ctx.globalAlpha = Math.min(1, 0.25 + enter * 0.75);
    ctx.translate(width * (1 - enter), 0);
  } else if (transition === 'zoom') {
    ctx.globalAlpha = enter;
    const s = 0.94 + 0.06 * enter;
    ctx.translate(width / 2, height / 2);
    ctx.scale(s, s);
    ctx.translate(-width / 2, -height / 2);
  } else if (transition === 'wipe') {
    ctx.beginPath();
    ctx.rect(0, 0, width * enter, height);
    ctx.clip();
  }

  if (zoomFactor !== 1) {
    ctx.translate(width / 2, height / 2);
    ctx.scale(zoomFactor, zoomFactor);
    ctx.translate(-width / 2, -height / 2);
  }

  ctx.drawImage(currentImg, 0, 0, width, height);
  ctx.restore();
}

/**
 * Renderiza os slides rasterizados do backend em vídeo animado WebM diretamente
 * no navegador (via Canvas + MediaRecorder), aplicando o `DeckMotionConfig`.
 */
export async function exportAnimatedDeckToWebm({
  postId,
  content,
  motion,
  fileNameBase,
  onProgress,
  signal,
}: ExportAnimatedDeckOptions): Promise<void> {
  const mimeType = pickWebmMimeType();
  if (!mimeType) {
    throw new Error('Seu navegador não suporta gravação de vídeo WebM (MediaRecorder).');
  }

  const slides = content.slides ?? [];
  if (slides.length === 0) {
    throw new Error('Este design ainda não possui slides para exportar.');
  }

  const effectiveMotion = motion ?? DEFAULT_PRESENTATION_MOTION;
  const token = getAuthToken();
  const images: HTMLImageElement[] = [];

  for (let i = 0; i < slides.length; i++) {
    if (signal?.aborted) throw new Error('Exportação de vídeo cancelada.');
    onProgress?.({ phase: 'fetching', done: i, total: slides.length });
    const resp = await fetch(`${API_BASE}/posts/${postId}/export?slide=${i}&format=png`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal,
    });
    if (!resp.ok) {
      throw new Error(`Não foi possível rasterizar o slide ${i + 1} para o vídeo.`);
    }
    const blob = await resp.blob();
    images.push(await loadImageFromBlob(blob));
    onProgress?.({ phase: 'fetching', done: i + 1, total: slides.length });
  }

  // Limita resolução máxima mantendo a proporção exata (ex: 1080x1920, 1080x1350, 1280x720).
  const srcW = Math.max(320, content.width || 1080);
  const srcH = Math.max(320, content.height || 1080);
  const maxDim = Math.max(srcW, srcH);
  const scaleDown = maxDim > 1920 ? 1920 / maxDim : 1;
  const canvasW = Math.round(srcW * scaleDown);
  const canvasH = Math.round(srcH * scaleDown);

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto 2D do navegador indisponível.');
  }

  const timeline = computeCompositionTimeline(slides.length, effectiveMotion, 30);
  const stream = canvas.captureStream(timeline.fps);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: 6_000_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = () => reject(new Error('Falha ao gravar stream de vídeo WebM.'));
  });

  recorder.start(250);
  const frameIntervalMs = 1000 / timeline.fps;

  for (const entry of timeline.entries) {
    const img = images[entry.index]!;
    const prevImg = entry.index > 0 ? images[entry.index - 1]! : null;
    const slideMotion = resolveSlideMotion(effectiveMotion, entry.index);
    const cinematicZoom = slideMotion.preset === 'cinematic' || slideMotion.preset === 'kinetic';

    for (let f = 0; f < entry.durationFrames; f++) {
      if (signal?.aborted) {
        recorder.stop();
        throw new Error('Exportação de vídeo cancelada.');
      }

      drawFrameTransition(
        ctx,
        canvasW,
        canvasH,
        img,
        prevImg,
        f,
        entry.durationFrames,
        timeline.transitionFrames,
        slideMotion.transition,
        cinematicZoom,
      );

      if (f % 10 === 0 || f === entry.durationFrames - 1) {
        const globalFrame = entry.startFrame + f + 1;
        onProgress?.({
          phase: 'rendering',
          done: globalFrame,
          total: timeline.durationInFrames,
        });
      }

      await new Promise((r) => setTimeout(r, frameIntervalMs));
    }
  }

  recorder.stop();
  const videoBlob = await stopped;

  const safeBase = (fileNameBase || `criativo-${postId.slice(0, 8)}`)
    .replace(/[^a-zA-Z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'apresentacao';

  const url = URL.createObjectURL(videoBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeBase}-animado.webm`;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
