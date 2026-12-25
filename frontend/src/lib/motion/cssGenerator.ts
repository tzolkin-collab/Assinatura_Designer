import { MOTION_PRESETS } from './presets';
import { computeShrinkingDelay, scaleDurationMs } from './tokens';
import { resolveSlideMotion, type DeckMotionConfig } from './types';

/**
 * Gera CSS declarativo e 100% livre de JS para animar os elementos internos de um
 * slide HTML dentro do iframe com `sandbox=""`.
 *
 * Princípios aplicados:
 * - Apenas `transform`, `opacity`, `clip-path` e `stroke-dashoffset` (GPU/compositor).
 * - Nunca usa `scale(0)` (mínimo 0.93) nem `ease-in` em entradas.
 * - Stagger não-uniforme decrescente com teto para não atrasar a leitura.
 * - `prefers-reduced-motion: reduce` colapsa todo movimento e atraso para fade puro.
 */
export function buildSlideMotionCss(
  config: DeckMotionConfig,
  slideIndex?: number,
): string {
  const effective = typeof slideIndex === 'number'
    ? resolveSlideMotion(config, slideIndex)
    : config;

  if (effective.preset === 'none') return '';

  const spec = MOTION_PRESETS[effective.preset] ?? MOTION_PRESETS.editorial;
  const leadDur = scaleDurationMs(spec.lead.durationMs, effective.speed);
  const leadDelay = scaleDurationMs(spec.lead.baseDelayMs, effective.speed);
  const supportDur = scaleDurationMs(spec.support.durationMs, effective.speed);
  const supportBase = scaleDurationMs(spec.support.baseDelayMs, effective.speed);
  const mediaDur = scaleDurationMs(spec.media.durationMs, effective.speed);
  const mediaBase = scaleDurationMs(spec.media.baseDelayMs, effective.speed);
  const decoDur = scaleDurationMs(spec.decoration.durationMs, effective.speed);
  const decoDelay = scaleDurationMs(spec.decoration.baseDelayMs, effective.speed);

  const supportDelays = [0, 1, 2, 3, 4, 5].map((i) =>
    supportBase + computeShrinkingDelay(
      i,
      scaleDurationMs(spec.support.staggerStepMs, effective.speed),
      scaleDurationMs(spec.support.maxStaggerMs, effective.speed),
    ),
  );

  const svgBlock = effective.enableSvgDraw
    ? `
@keyframes agySvgDraw {
  from {
    stroke-dashoffset: 480;
    opacity: 0.2;
  }
  to {
    stroke-dashoffset: 0;
    opacity: 1;
  }
}
.slide-root [data-motion="svg-draw"],
.slide-root [data-motion="svg-draw"] path,
.slide-root [data-motion="svg-draw"] line,
.slide-root [data-motion="svg-draw"] polyline,
.slide-root [data-motion="svg-draw"] circle {
  stroke-dasharray: 480;
  animation: agySvgDraw ${Math.max(420, leadDur + 120)}ms ${spec.cssEasing} ${leadDelay + 60}ms both;
}
.slide-root svg[data-motion="svg-draw"] {
  stroke-dasharray: none;
  animation: agyDecoFade ${decoDur}ms ${spec.cssEasing} ${decoDelay}ms both;
}`
    : '';

  return `
@keyframes agyLeadEnter {
  from {
    opacity: 0;
    transform: translate3d(0, ${spec.lead.distanceY}px, 0) scale(${spec.lead.scaleFrom});
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale(1);
  }
}

@keyframes agySupportEnter {
  from {
    opacity: 0;
    transform: translate3d(0, ${spec.support.distanceY}px, 0) scale(${spec.support.scaleFrom});
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale(1);
  }
}

@keyframes agyMediaEnter {
  from {
    opacity: 0;
    transform: translate3d(0, ${spec.media.distanceY}px, 0) scale(${spec.media.scaleFrom});
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0) scale(1);
  }
}

@keyframes agyDecoFade {
  from { opacity: 0; }
  to { opacity: 1; }
}

.slide-root [data-motion="lead"],
.slide-root [data-role="headline"],
.slide-root h1,
.slide-root h2 {
  animation: agyLeadEnter ${leadDur}ms ${spec.cssEasing} ${leadDelay}ms both;
}

.slide-root [data-motion="support"],
.slide-root [data-role="subtitle"],
.slide-root [data-role="body"],
.slide-root [data-role="cta"],
.slide-root p,
.slide-root li {
  animation: agySupportEnter ${supportDur}ms ${spec.cssEasing} ${supportDelays[0]}ms both;
}

.slide-root [data-motion="support"]:nth-of-type(2),
.slide-root p:nth-of-type(2),
.slide-root li:nth-of-type(2) {
  animation-delay: ${supportDelays[1]}ms;
}

.slide-root [data-motion="support"]:nth-of-type(3),
.slide-root p:nth-of-type(3),
.slide-root li:nth-of-type(3) {
  animation-delay: ${supportDelays[2]}ms;
}

.slide-root [data-motion="support"]:nth-of-type(4),
.slide-root p:nth-of-type(4),
.slide-root li:nth-of-type(4) {
  animation-delay: ${supportDelays[3]}ms;
}

.slide-root [data-motion="support"]:nth-of-type(n+5),
.slide-root p:nth-of-type(n+5),
.slide-root li:nth-of-type(n+5) {
  animation-delay: ${supportDelays[4]}ms;
}

.slide-root [data-motion="media"],
.slide-root [data-photo-slot],
.slide-root [data-role="image"],
.slide-root img {
  animation: agyMediaEnter ${mediaDur}ms ${spec.cssEasing} ${mediaBase}ms both;
}

.slide-root [data-motion="decoration"] {
  animation: agyDecoFade ${decoDur}ms ${spec.cssEasing} ${decoDelay}ms both;
}

.slide-root [data-motion="static"],
.slide-root [data-motion="static"] * {
  animation: none !important;
}
${svgBlock}

@media (prefers-reduced-motion: reduce) {
  @keyframes agyReducedFade {
    from { opacity: 0; }
    to { opacity: 1; }
  }
  .slide-root [data-motion="lead"],
  .slide-root [data-motion="support"],
  .slide-root [data-motion="media"],
  .slide-root [data-motion="decoration"],
  .slide-root [data-motion="svg-draw"],
  .slide-root [data-role="headline"],
  .slide-root [data-role="subtitle"],
  .slide-root [data-role="body"],
  .slide-root [data-role="cta"],
  .slide-root [data-photo-slot],
  .slide-root [data-role="image"],
  .slide-root h1,
  .slide-root h2,
  .slide-root p,
  .slide-root li,
  .slide-root img {
    animation: agyReducedFade 180ms ease-out 0ms both !important;
  }
}
`.trim();
}
