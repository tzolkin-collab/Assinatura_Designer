'use client';

import { useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import { API_BASE } from '@/lib/api/client';
import { sanitize } from '@/components/design-document/HtmlSlideRenderer';
import { parseFontRefs } from '@/lib/design/fontFamilies';
import { buildLiveDeckDocument, type LiveDeckSource } from '@/lib/live-deck/document';
import type { LiveDeck } from '@/lib/live-deck/spec';

/** Versão do GSAP embutido no iframe (cópia de node_modules em public/live-deck/). */
export const LIVE_GSAP_FILE = '/live-deck/gsap-3.15.1.min.js';
const RUNTIME_FILE = '/live-deck/runtime.js';

let scriptsPromise: Promise<{ gsap: string; runtime: string }> | null = null;
function loadScripts() {
  scriptsPromise ??= Promise.all([
    fetch(LIVE_GSAP_FILE).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${LIVE_GSAP_FILE}: ${r.status}`)))),
    fetch(RUNTIME_FILE).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${RUNTIME_FILE}: ${r.status}`)))),
  ])
    .then(([gsap, runtime]) => ({ gsap, runtime }))
    .catch((err) => {
      scriptsPromise = null; // deixa tentar de novo na próxima montagem
      throw err;
    });
  return scriptsPromise;
}

// O iframe roda com origem opaca, e o Chrome recusa a ele o download da fonte na API (mesmo com
// CORS aberto). A página baixa os arquivos e entrega como data:, que o font-src já permite.
const fontCache = new Map<string, Promise<string | null>>();
function fontAsDataUrl(assetId: string): Promise<string | null> {
  let p = fontCache.get(assetId);
  if (!p) {
    p = fetch(`${API_BASE}/public/fonts/${assetId}`)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then(
        (blob) =>
          new Promise<string | null>((resolve) => {
            const fr = new FileReader();
            fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : null);
            fr.onerror = () => resolve(null);
            fr.readAsDataURL(blob);
          }),
      )
      .catch(() => {
        fontCache.delete(assetId);
        return null; // sem o arquivo, o iframe tenta a URL da API (e cai na fonte reserva se falhar)
      });
    fontCache.set(assetId, p);
  }
  return p;
}

export interface LiveDeckState {
  slide: number;
  step: number;
  builds: number;
  total: number;
}

export interface LiveDeckHandle {
  next: () => void;
  prev: () => void;
  go: (slide: number, animate?: boolean) => void;
  focus: () => void;
}

export interface LiveDeckPlayerProps {
  source: LiveDeckSource;
  live: LiveDeck;
  /** Slide inicial (a partir de 1). Só vale na montagem. */
  start?: number;
  title?: string;
  onState?: (s: LiveDeckState) => void;
  onEscape?: () => void;
  onFullscreen?: () => void;
  className?: string;
  ref?: Ref<LiveDeckHandle>;
}

/**
 * Apresentação ao vivo: um iframe com todos os slides e o runtime de movimento.
 *
 * O iframe roda com `sandbox="allow-scripts"` SEM `allow-same-origin`: o único script lá
 * dentro é o nosso runtime (o HTML dos slides chega sanitizado), e mesmo assim a origem é
 * opaca, sem acesso a cookie, token ou storage do app. A conversa com esta página é só por
 * postMessage, e daqui só se aceita mensagem vinda desse iframe.
 */
export default function LiveDeckPlayer({
  source,
  live,
  start,
  title,
  onState,
  onEscape,
  onFullscreen,
  className,
  ref,
}: LiveDeckPlayerProps) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [scripts, setScripts] = useState<{ gsap: string; runtime: string } | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [fontData, setFontData] = useState<Record<string, string> | null>(null);
  const [startAt] = useState(start); // o slide inicial só vale na montagem
  const handlers = useRef({ onState, onEscape, onFullscreen });
  useEffect(() => {
    handlers.current = { onState, onEscape, onFullscreen };
  }, [onState, onEscape, onFullscreen]);

  useEffect(() => {
    let alive = true;
    loadScripts()
      .then((s) => alive && setScripts(s))
      .catch(() => alive && setErro('Não deu para carregar o player ao vivo.'));
    return () => {
      alive = false;
    };
  }, []);

  const fontIds = useMemo(() => parseFontRefs(source.fontFaces).map((r) => r.assetId).join(','), [source.fontFaces]);
  useEffect(() => {
    let alive = true;
    const ids = fontIds ? fontIds.split(',') : [];
    Promise.all(ids.map((id) => fontAsDataUrl(id).then((url) => [id, url] as const))).then((pairs) => {
      if (!alive) return;
      const map: Record<string, string> = {};
      for (const [id, url] of pairs) if (url) map[id] = url;
      setFontData(map);
    });
    return () => {
      alive = false;
    };
  }, [fontIds]);

  const srcDoc = useMemo(() => {
    if (!scripts || !fontData) return '';
    return buildLiveDeckDocument({
      source,
      live,
      sanitize,
      gsapSrc: scripts.gsap,
      runtimeSrc: scripts.runtime,
      apiBase: API_BASE,
      start: startAt,
      title,
      fontData,
    });
  }, [scripts, fontData, source, live, title, startAt]);

  useEffect(() => {
    function onMessage(e: MessageEvent) {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const m = e.data as { source?: string; type?: string } & Partial<LiveDeckState>;
      if (!m || m.source !== 'live-deck') return;
      if (m.type === 'state' && typeof m.slide === 'number') {
        handlers.current.onState?.({ slide: m.slide, step: m.step ?? 0, builds: m.builds ?? 0, total: m.total ?? 0 });
      } else if (m.type === 'escape') handlers.current.onEscape?.();
      else if (m.type === 'fullscreen') handlers.current.onFullscreen?.();
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  useImperativeHandle(ref, () => {
    const send = (msg: Record<string, unknown>) =>
      frameRef.current?.contentWindow?.postMessage({ source: 'live-deck-host', ...msg }, '*');
    return {
      next: () => send({ cmd: 'next' }),
      prev: () => send({ cmd: 'prev' }),
      go: (slide, animate = true) => send({ cmd: 'go', slide, animate }),
      focus: () => frameRef.current?.focus(),
    };
  }, []);

  if (erro) {
    return (
      <div className={className} style={{ display: 'grid', placeItems: 'center', color: '#bbb', fontSize: 14 }}>
        {erro}
      </div>
    );
  }
  if (!srcDoc) return <div className={className} style={{ background: '#000' }} />;

  return (
    <iframe
      ref={frameRef}
      className={className}
      title={title ?? 'Apresentação ao vivo'}
      // Nunca acrescentar allow-same-origin: com allow-scripts junto, o sandbox deixa de existir.
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      onLoad={() => frameRef.current?.focus()}
      style={{ width: '100%', height: '100%', border: 0, display: 'block', background: '#000' }}
    />
  );
}
