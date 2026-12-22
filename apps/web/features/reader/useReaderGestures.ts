"use client";

import { useCallback, useRef } from "react";
import type { PointerEvent } from "react";

export type ReaderGestureDirection = "ltr" | "rtl";

export type ReaderGestureHandlers = {
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerUp: (event: PointerEvent<HTMLDivElement>) => void;
  onPointerCancel: () => void;
};

type ReaderGestureOptions = {
  enabled: boolean;
  direction: ReaderGestureDirection;
  onPrevious: () => void;
  onNext: () => void;
  onCenter: () => void;
};

type StartPoint = { x: number; y: number; pointerId: number };
const SWIPE_MIN_DISTANCE = 48;
const TAP_MOVE_TOLERANCE = 12;

export function useReaderGestures({
  enabled,
  direction,
  onPrevious,
  onNext,
  onCenter,
}: ReaderGestureOptions): ReaderGestureHandlers {
  const startRef = useRef<StartPoint | null>(null);

  const callbacksRef = useRef({ onPrevious, onNext, onCenter });
  callbacksRef.current = { onPrevious, onNext, onCenter };

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      startRef.current = null;

      if (
        !enabled ||
        event.ctrlKey ||
        (window.visualViewport?.scale ?? 1) > 1 ||
        event.button !== 0 ||
        !event.isPrimary
      )
        return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("button, a, input, select, textarea, [role='button']")
      )
        return;
      startRef.current = {
        x: event.clientX,
        y: event.clientY,
        pointerId: event.pointerId,
      };
    },
    [enabled],
  );

  const onPointerUp = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      const start = startRef.current;
      startRef.current = null;
      if (!enabled || !start || start.pointerId !== event.pointerId) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (event.ctrlKey || (window.visualViewport?.scale ?? 1) > 1) return;
      if (Math.hypot(dx, dy) < TAP_MOVE_TOLERANCE) {
        const bounds = event.currentTarget.getBoundingClientRect();
        const fraction = (event.clientX - bounds.left) / bounds.width;
        if (fraction >= 0.33 && fraction <= 0.67)
          callbacksRef.current.onCenter();
        else if (fraction < 0.33 === (direction === "ltr"))
          callbacksRef.current.onPrevious();
        else callbacksRef.current.onNext();
        return;
      }
      if (
        Math.abs(dx) < SWIPE_MIN_DISTANCE ||
        Math.abs(dx) < Math.abs(dy) * 1.6
      )
        return;
      const next = direction === "ltr" ? dx < 0 : dx > 0;
      if (next) callbacksRef.current.onNext();
      else callbacksRef.current.onPrevious();
    },
    [direction, enabled],
  );

  const onPointerCancel = useCallback(() => {
    startRef.current = null;
  }, []);
  return { onPointerDown, onPointerUp, onPointerCancel };
}
