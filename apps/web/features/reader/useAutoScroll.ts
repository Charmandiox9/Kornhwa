"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type AutoScrollDirection = "down" | "up";

const SPEEDS = [1, 2, 3, 4] as const;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function useAutoScroll({
  disabled = false,
}: { disabled?: boolean } = {}) {
  const [active, setActive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const [direction, setDirection] = useState<AutoScrollDirection>("down");

  const speedRef = useRef(speed);
  speedRef.current = speed;
  const directionRef = useRef(direction);
  directionRef.current = direction;

  const stop = useCallback(() => {
    setActive(false);
    setPaused(false);
  }, []);

  const toggle = useCallback(() => {
    if (disabled || prefersReducedMotion()) {
      setActive(false);
      setPaused(false);
      return;
    }
    setActive((prev) => !prev);
    setPaused(false);
  }, [disabled]);

  const togglePause = useCallback(() => {
    setPaused((prev) => (active ? !prev : false));
  }, [active]);

  const cycleSpeed = useCallback(() => {
    setSpeed((prev) => {
      const idx = SPEEDS.indexOf(prev);
      return SPEEDS[(idx + 1) % SPEEDS.length];
    });
  }, []);

  const toggleDirection = useCallback(() => {
    setDirection((prev) => (prev === "down" ? "up" : "down"));
  }, []);

  useEffect(() => {
    if (disabled) {
      setActive(false);
      setPaused(false);
    }
  }, [disabled]);

  useEffect(() => {
    if (!active || paused || disabled) return;
    if (prefersReducedMotion()) {
      setActive(false);
      setPaused(false);
      return;
    }

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
    const handleMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setActive(false);
        setPaused(false);
      }
    };
    mediaQuery?.addEventListener("change", handleMotionChange);

    let rafId = 0;
    let lastTime = performance.now();
    let carry = 0;
    let lastDirection = directionRef.current;

    const tick = (now: number) => {
      const dt = Math.min(50, Math.max(0, now - lastTime));
      lastTime = now;

      const currentDirection = directionRef.current;
      if (currentDirection !== lastDirection) {
        carry = 0;
        lastDirection = currentDirection;
      }

      const step = (speedRef.current * 1.4 * dt) / 16;
      carry += currentDirection === "down" ? step : -step;
      const move = Math.trunc(carry);
      if (move !== 0) {
        carry -= move;
        window.scrollBy(0, move);
      }

      const atTop = currentDirection === "up" && window.scrollY <= 0;
      const atBottom =
        currentDirection === "down" &&
        window.scrollY + window.innerHeight >=
          document.documentElement.scrollHeight - 1;

      if (atTop || atBottom) {
        setActive(false);
        setPaused(false);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      mediaQuery?.removeEventListener("change", handleMotionChange);
    };
  }, [active, paused, disabled]);

  return {
    active,
    paused,
    speed,
    direction,
    toggle,
    stop,
    togglePause,
    cycleSpeed,
    toggleDirection,
  };
}
