'use client';

import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { animated, useSpring, type SpringValue } from '@react-spring/web';
import { SPRING_DECK, SPRING_GENTLE } from '../tokens';

export const SpringDiv = animated.div;

export interface UseSpringDeckGestureOptions {
  index: number;
  count: number;
  onNext: () => void;
  onPrev: () => void;
  enabled: boolean;
  reducedMotion: boolean;
}

export interface SpringDeckGestureResult {
  x: SpringValue<number>;
  scale: SpringValue<number>;
  bind: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  };
}

function rubberBand(delta: number, atEdge: boolean): number {
  if (!atEdge) return delta;
  const sign = delta < 0 ? -1 : 1;
  const abs = Math.abs(delta);
  return sign * (abs * 0.28) / (1 + abs * 0.0025);
}

/**
 * Rastreamento 1:1 com física de molas (@react-spring/web):
 * - Acompanha o dedo/mouse sem delay durante o arraste.
 * - Aplica resistência elástica (rubber-band) no primeiro e último slides.
 * - Aceita fling por velocidade ou por distância (> 18% da largura ou 72px).
 * - Totalmente interrompível no meio da animação.
 */
export function useSpringDeckGesture({
  index,
  count,
  onNext,
  onPrev,
  enabled,
  reducedMotion,
}: UseSpringDeckGestureOptions): SpringDeckGestureResult {
  const dragState = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    startTime: number;
    width: number;
    lockedHorizontal: boolean;
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startY: 0,
    startTime: 0,
    width: 600,
    lockedHorizontal: false,
  });

  const [springs, api] = useSpring(() => ({
    x: 0,
    scale: 1,
    config: SPRING_DECK.reactSpring,
  }));

  const resetSpring = useCallback(() => {
    api.start({
      x: 0,
      scale: 1,
      immediate: reducedMotion,
      config: SPRING_DECK.reactSpring,
    });
  }, [api, reducedMotion]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || count <= 1 || e.button > 0) return;
      const rect = e.currentTarget.getBoundingClientRect();
      dragState.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startTime: performance.now(),
        width: Math.max(240, rect.width),
        lockedHorizontal: false,
      };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    [enabled, count],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const st = dragState.current;
      if (!st.active || st.pointerId !== e.pointerId) return;
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;

      if (!st.lockedHorizontal) {
        if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 8) {
          st.active = false;
          resetSpring();
          return;
        }
        if (Math.abs(dx) > 6) {
          st.lockedHorizontal = true;
        } else {
          return;
        }
      }

      const atStartEdge = index <= 0 && dx > 0;
      const atEndEdge = index >= count - 1 && dx < 0;
      const visualX = rubberBand(dx, atStartEdge || atEndEdge);
      const shrink = reducedMotion ? 1 : Math.max(0.975, 1 - Math.abs(visualX) / (st.width * 6));

      api.start({
        x: visualX,
        scale: shrink,
        immediate: true,
      });
    },
    [api, count, index, reducedMotion, resetSpring],
  );

  const finishDrag = useCallback(
    (e: ReactPointerEvent<HTMLElement>, cancelled: boolean) => {
      const st = dragState.current;
      if (!st.active || st.pointerId !== e.pointerId) return;
      st.active = false;
      st.pointerId = null;

      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture?.(e.pointerId);
      }

      if (cancelled || !st.lockedHorizontal) {
        resetSpring();
        return;
      }

      const dx = e.clientX - st.startX;
      const elapsed = Math.max(16, performance.now() - st.startTime);
      const velocity = dx / elapsed; // px/ms
      const threshold = Math.min(120, Math.max(56, st.width * 0.18));

      if ((dx < -threshold || velocity < -0.45) && index < count - 1) {
        onNext();
      } else if ((dx > threshold || velocity > 0.45) && index > 0) {
        onPrev();
      }

      resetSpring();
    },
    [count, index, onNext, onPrev, resetSpring],
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishDrag(e, false),
    [finishDrag],
  );

  const onPointerCancel = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => finishDrag(e, true),
    [finishDrag],
  );

  return {
    x: springs.x,
    scale: springs.scale,
    bind: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
    },
  };
}

export interface UseSpringParallaxTiltOptions {
  enabled: boolean;
  reducedMotion: boolean;
  maxDeg?: number;
}

export interface SpringParallaxTiltResult {
  rotateX: SpringValue<number>;
  rotateY: SpringValue<number>;
  bind: {
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
    onPointerLeave: () => void;
  };
}

/**
 * Parallax 3D orgânico por mola suave seguindo o ponteiro.
 * Respeita `reducedMotion` e ignora toques (`pointerType === 'touch'`).
 */
export function useSpringParallaxTilt({
  enabled,
  reducedMotion,
  maxDeg = 2.4,
}: UseSpringParallaxTiltOptions): SpringParallaxTiltResult {
  const [springs, api] = useSpring(() => ({
    rotateX: 0,
    rotateY: 0,
    config: SPRING_GENTLE.reactSpring,
  }));

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (!enabled || reducedMotion || e.pointerType === 'touch') return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      api.start({
        rotateX: Number((-ny * maxDeg).toFixed(3)),
        rotateY: Number((nx * maxDeg).toFixed(3)),
        config: SPRING_GENTLE.reactSpring,
      });
    },
    [api, enabled, maxDeg, reducedMotion],
  );

  const onPointerLeave = useCallback(() => {
    api.start({
      rotateX: 0,
      rotateY: 0,
      immediate: reducedMotion,
      config: SPRING_GENTLE.reactSpring,
    });
  }, [api, reducedMotion]);

  return {
    rotateX: springs.rotateX,
    rotateY: springs.rotateY,
    bind: { onPointerMove, onPointerLeave },
  };
}
