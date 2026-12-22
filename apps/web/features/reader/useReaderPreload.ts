"use client";

import { useEffect } from "react";
import { ReaderPage } from "@/features/catalog/types";
import { media } from "@/features/catalog/covers";

export function useReaderPreload(
  pages: ReaderPage[] | undefined,
  index: number,
  step: number,
  enabled: boolean,
) {
  useEffect(() => {
    if (!enabled || !pages?.length || typeof window === "undefined") return;
    const connection = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    if (
      connection?.saveData ||
      connection?.effectiveType === "slow-2g" ||
      connection?.effectiveType === "2g"
    )
      return;
    const count = connection?.effectiveType === "3g" ? 1 : 2;
    const targets = Array.from(
      { length: count },
      (_, offset) => pages[index + step + offset],
    ).filter((page): page is ReaderPage => Boolean(page));
    const images = targets.map((page) => {
      const image = new Image();
      image.fetchPriority = "low";
      image.src = media(page.id);
      return image;
    });
    return () => {
      for (const image of images) image.removeAttribute("src");
    };
  }, [pages, index, step, enabled]);
}
