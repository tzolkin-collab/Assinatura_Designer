'use client';

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { fontFaceCss, parseFontRefs, remoteFontHrefs } from '@/lib/design/fontFamilies';
import { useBrandFontData } from '@/lib/design/brandFontData';
import { API_BASE } from '@/lib/api/client';
import { buildSlideMotionCss } from '@/lib/motion/cssGenerator';
import type { DeckMotionConfig } from '@/lib/motion/types';
import { SLIDE_TEXT_EDIT_SCRIPT } from './slideTextEditScript';

export interface HtmlSlide {
  html: string;
  css?: string;
}

export interface HtmlDesignContentLike {
  kind?: string;
  width: number;
  height: number;
  fonts: string[];
  /** Fontes próprias da marca (referências à biblioteca). */
  fontFaces?: unknown;
  slides: HtmlSlide[];
}

export interface HtmlSlideRendererProps {
  content: HtmlDesignContentLike | unknown;
  activeSlide?: number;
  onSlideChange?: (index: number) => void;
  hideNav?: boolean;
  mode?: 'contain' | 'cover';
  className?: string;
  inspectorMode?: boolean;
  /** Dois cliques num texto do slide editam ali mesmo; o pai recebe SLIDE_TEXT_EDITED por postMessage. */
  textEditable?: boolean;
  /** Configuração declarativa de motion; ativa apenas quando `motionPlayback === 'play'`. */
  motion?: DeckMotionConfig | null;
  motionPlayback?: 'play' | 'static';
  replayKey?: number;
}

function isHtmlDesign(value: unknown): value is HtmlDesignContentLike {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return Array.isArray(v.slides) && typeof v.width === 'number' && typeof v.height === 'number';
}

/** Tira script, handlers on*, iframe/object/embed/link/meta e `javascript:` do HTML/CSS gerado. */
export function sanitize(s: string): string {
  return String(s)
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<\/?(?:iframe|object|embed|link|meta)[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

function buildSlideDoc(
  slide: HtmlSlide,
  fonts: string[],
  width: number,
  height: number,
  inspectorMode?: boolean,
  fontFaces?: unknown,
  motionCss = '',
  /** Fontes próprias já baixadas pela página (data:). O iframe, de origem opaca, não consegue buscá-las na API. */
  fontData?: Record<string, string> | null,
  textEditable?: boolean,
): string {
  const css = sanitize(slide.css ?? '');
  const html = sanitize(slide.html ?? '');
  const ownFaces = parseFontRefs(fontFaces);
  
  const inspectorScript = inspectorMode ? `
<script>
  document.addEventListener('mouseover', (e) => {
    if (e.target === document.body || e.target.classList.contains('slide-root')) return;
    e.target.dataset.originalOutline = e.target.style.outline || '';
    e.target.dataset.originalCursor = e.target.style.cursor || '';
    e.target.style.outline = '2px solid #FF6B35';
    e.target.style.cursor = 'crosshair';
  });
  document.addEventListener('mouseout', (e) => {
    if (e.target === document.body || e.target.classList.contains('slide-root')) return;
    e.target.style.outline = e.target.dataset.originalOutline || '';
    e.target.style.cursor = e.target.dataset.originalCursor || '';
  });
  // Caminho único do elemento a partir do .slide-root (tag.classe:nth-of-type),
  // para a IA localizar o elemento EXATO mesmo quando classes se repetem.
  function pathOf(el) {
    const parts = [];
    let cur = el;
    while (cur && !cur.classList.contains('slide-root') && cur !== document.body) {
      let seg = cur.tagName.toLowerCase();
      if (cur.id) { parts.unshift(seg + '#' + cur.id); break; }
      const cls = typeof cur.className === 'string' ? cur.className.trim().split(/\\s+/).filter(Boolean) : [];
      if (cls.length) seg += '.' + cls.slice(0, 2).join('.');
      const parent = cur.parentElement;
      if (parent) {
        const siblings = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
        if (siblings.length > 1) seg += ':nth-of-type(' + (siblings.indexOf(cur) + 1) + ')';
      }
      parts.unshift(seg);
      cur = parent;
    }
    return parts.join(' > ');
  }

  document.addEventListener('click', (e) => {
    if (e.target === document.body || e.target.classList.contains('slide-root')) return;
    e.preventDefault();
    e.stopPropagation();

    const target = e.target;
    let identifier = target.tagName.toLowerCase();
    if (target.id) {
      identifier += '#' + target.id;
    } else if (target.className && typeof target.className === 'string') {
      identifier += '.' + target.className.trim().split(/\\s+/).filter(Boolean).join('.');
    }

    const data = {
      tagName: target.tagName.toLowerCase(),
      id: target.id,
      className: typeof target.className === 'string' ? target.className : '',
      text: target.textContent?.slice(0, 80).trim(),
      src: target.src,
      href: target.href,
      identifier,
      // O contexto que a IA precisa para acertar o elemento EXATO no arquivo:
      path: pathOf(target),
      outerHTML: target.outerHTML ? target.outerHTML.slice(0, 800) : ''
    };

    window.parent.postMessage({ type: 'ELEMENT_SELECTED', data }, '*');
  }, true);
</script>
` : '';

  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${remoteFontHrefs(fonts, ownFaces).map((href) => `<link href="${href}" rel="stylesheet">`).join('\n')}
<style>${fontFaceCss(ownFaces, API_BASE, (r) => fontData?.[r.assetId])}*{margin:0;padding:0;box-sizing:border-box;}html,body{width:${width}px;height:${height}px;overflow:hidden;}.slide-root{width:${width}px;height:${height}px;position:relative;overflow:hidden;}${css}${motionCss ? `\n${motionCss}` : ''}</style>
</head><body><div class="slide-root">${html}</div>${inspectorScript}${
    // O inspetor e a edição de texto disputam o mesmo clique: com o inspetor ligado, só ele.
    textEditable && !inspectorMode ? `<script>${SLIDE_TEXT_EDIT_SCRIPT}</script>` : ''
  }</body></html>`;
}

export default function HtmlSlideRenderer({
  content,
  activeSlide: controlledSlide,
  onSlideChange,
  hideNav = false,
  mode = 'contain',
  className,
  inspectorMode,
  textEditable,
  motion,
  motionPlayback = 'static',
  replayKey = 0,
}: HtmlSlideRendererProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [internalIdx, setInternalIdx] = useState(0);

  const valid = isHtmlDesign(content);
  const width = valid ? content.width : 1080;
  const height = valid ? content.height : 1080;

  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const obs = new ResizeObserver(([entry]) => {
      const { width: cw, height: ch } = entry.contentRect;
      if (cw <= 0 || ch <= 0) return;
      // 'contain' precisa caber nas DUAS dimensões do container (senão um slide
      // quadrado/retrato num container baixo e largo transborda por baixo, cobrindo
      // a navegação que fica ao lado — só width/width ignorava a altura disponível).
      setScale(mode === 'cover' ? Math.max(cw / width, ch / height) : Math.min(cw / width, ch / height));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [width, height, mode]);

  const slides = valid ? content.slides : [];
  const rawIdx = controlledSlide ?? internalIdx;
  const activeIdx = Math.min(Math.max(rawIdx, 0), Math.max(0, slides.length - 1));

  // Enquanto as fontes próprias baixam o slide aparece com a fonte reserva e troca sozinho quando
  // elas chegam: melhor que segurar o palco em branco.
  const fontData = useBrandFontData(valid ? content.fontFaces : undefined);

  const srcDoc = useMemo(() => {
    if (!valid || !slides[activeIdx]) return '';
    const motionCss = motion && motionPlayback === 'play' && motion.preset !== 'none'
      ? buildSlideMotionCss(motion, activeIdx)
      : '';
    return buildSlideDoc(slides[activeIdx], content.fonts, width, height, inspectorMode, content.fontFaces, motionCss, fontData, textEditable);
  }, [valid, slides, activeIdx, content, width, height, inspectorMode, motion, motionPlayback, fontData, textEditable]);

  if (!valid) {
    return <div className={className} style={{ display: 'grid', placeItems: 'center', color: '#888', fontSize: 12 }}>Design inválido</div>;
  }

  const handleChange = (i: number) => {
    if (controlledSlide === undefined) setInternalIdx(i);
    onSlideChange?.(i);
  };

  const innerStyle: CSSProperties = {
    width,
    height,
    border: 0,
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginTop: -height / 2,
    marginLeft: -width / 2,
    transform: `scale(${scale})`,
    transformOrigin: 'center center',
  };

  return (
    // absolute+inset preenche a partir da caixa do ancestral posicionado mais próximo —
    // width/height:100% quebrava dentro de um item flex (.slideWrap na Fábrica) cujo
    // tamanho vem de flex-grow, não de uma altura "definida" pra fins de resolução de %.
    <div className={className} style={{ position: 'absolute', inset: 0 }}>
      <div
        ref={outerRef}
        style={{
          position: 'absolute',
          inset: 0,
          overflow: 'hidden',
        }}
      >
        {scale > 0 && (
          <iframe
            key={motionPlayback === 'play' ? `${activeIdx}-${replayKey}` : undefined}
            title={`Slide ${activeIdx + 1}`}
            // Nunca allow-scripts + allow-same-origin juntos: a combinação anula o sandbox e o HTML
            // gerado pela IA leria o token de login do app. O inspetor só precisa rodar o próprio
            // script e falar com o pai por postMessage — funciona com origem opaca.
            sandbox={inspectorMode || textEditable ? 'allow-scripts' : ''}
            srcDoc={srcDoc}
            scrolling="no"
            style={innerStyle}
          />
        )}
      </div>
      {!hideNav && slides.length > 1 && (
        <div style={{ display: 'flex', gap: 6, justifyContent: 'center', marginTop: 8 }}>
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              onClick={() => handleChange(i)}
              aria-label={`Ver slide ${i + 1}`}
              style={{
                width: 8, height: 8, borderRadius: '50%', border: 0, cursor: 'pointer',
                background: i === activeIdx ? '#FF6B35' : 'rgba(0,0,0,0.2)',
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
