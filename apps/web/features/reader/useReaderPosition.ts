"use client";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { Point } from "./useReadingProgress";
const anchor = () => window.innerHeight * 0.35;

export function useReaderPosition(
  total: number,
  paged: boolean,
  step: number,
  layout: string,
  initial: Point | null,
  save: (point: Point) => Promise<void>,
  markRead: () => Promise<void>,
) {
  const [index, setIndex] = useState(initial?.index ?? 0);
  const current = useRef<Point>(initial ?? { index: 0, offset: 0 });
  const pages = useRef<(HTMLDivElement | null)[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const ignoreScroll = useRef<number | null>(null);
  const flush = useCallback(() => {
    if (timer.current === undefined) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    void save(current.current);
  }, [save]);

  const align = useCallback((point: Point) => {
    const el = pages.current[point.index];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const y =
      window.scrollY +
      rect.top +
      (point.offset ? rect.height * point.offset - anchor() : -100);
    window.scrollTo({ top: y, behavior: "instant" });
    ignoreScroll.current = window.scrollY;
  }, []);

  const goTo = useCallback(
    (target: number, offset = 0, persist = true) => {
      if (!total) return;
      window.clearTimeout(timer.current);
      timer.current = undefined;
      const next = { index: Math.max(0, Math.min(total - 1, target)), offset };
      current.current = next;
      setIndex(next.index);
      if (!paged) align(next);
      if (persist) void save(next);
    },
    [total, paged, align, save],
  );

  useLayoutEffect(() => {
    if (paged && !current.current.offset) {
      window.scrollTo(0, 0);
      ignoreScroll.current = window.scrollY;
    } else if (current.current.index || current.current.offset)
      align(current.current);
  }, [layout, paged, align, paged ? index : 0, step]);

  useEffect(() => {
    if (!total) return;

    const last = pages.current[total - 1];
    function checkEnd() {
      if (!last || last.getBoundingClientRect().bottom > window.innerHeight + 1)
        return;
      const image = last.querySelector("img");
      if (image?.complete && image.naturalWidth) void markRead();
    }
    last?.addEventListener("load", checkEnd, true);
    checkEnd();
    let frame = 0;
    function measure() {
      frame = 0;
      // Las páginas son contiguas y se ordenan por su coordenada vertical.
      const y = anchor();
      let lo = paged ? current.current.index : 0,
        hi = paged ? lo : total - 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if ((pages.current[mid]?.getBoundingClientRect().bottom ?? 0) < y)
          lo = mid + 1;
        else hi = mid;
      }
      const rect = pages.current[lo]?.getBoundingClientRect();
      if (!rect?.height) return;

      const reachedEnd =
        last && last.getBoundingClientRect().bottom <= window.innerHeight + 1;
      const nextIndex = reachedEnd && !paged ? total - 1 : lo;
      const offset =
        nextIndex === lo
          ? Math.max(0, Math.min(1, (y - rect.top) / rect.height))
          : 0;
      current.current = { index: nextIndex, offset };
      setIndex(nextIndex);
      if (reachedEnd) checkEnd();
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 500);
    }
    function scroll() {
      if (ignoreScroll.current === window.scrollY) return;
      ignoreScroll.current = null;
      if (!frame) frame = requestAnimationFrame(measure);
    }
    function resize() {
      cancelAnimationFrame(frame);
      frame = 0;
      align(current.current);
    }
    function finish() {
      if (frame) {
        cancelAnimationFrame(frame);
        measure();
      }
      flush();
    }
    function hide() {
      if (document.hidden) finish();
    }
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("resize", resize);
    window.addEventListener("pagehide", finish);
    document.addEventListener("visibilitychange", hide);
    return () => {
      last?.removeEventListener("load", checkEnd, true);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pagehide", finish);
      document.removeEventListener("visibilitychange", hide);
      cancelAnimationFrame(frame);
      flush();
    };
  }, [total, paged, step, markRead, save, flush, align, paged ? index : 0]);
  return { index, goTo, pages, current, flush };
}
