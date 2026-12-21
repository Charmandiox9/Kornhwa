"use client";
import { useCallback, useEffect, useState } from "react";

export type ReadingDirection = "ltr" | "rtl";
export type ReaderBackground = "dark" | "gray" | "light";
export type ReaderWidth = "600" | "720" | "900" | "1100" | "full";
export type ReaderGap = 0 | 4 | 12 | 24;

export type ReaderPrefs = {
  direction: ReadingDirection;
  width: ReaderWidth;
  gap: ReaderGap;
  background: ReaderBackground;
  doublePage: boolean;
};

const STORAGE_KEY = "kornhwa:reader-prefs:v1";
const CONSENT_KEY = "kornhwa:cookie-consent:v1";

function canPersistPreferences(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw) as { preferences?: boolean };
    return parsed.preferences !== false;
  } catch {
    return true;
  }
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  direction: "ltr",
  width: "720",
  gap: 4,
  background: "dark",
  doublePage: false,
};

export const READER_WIDTH_CSS: Record<ReaderWidth, string> = {
  "600": "min(100%, 600px)",
  "720": "min(100%, 720px)",
  "900": "min(100%, 900px)",
  "1100": "min(100%, 1100px)",
  full: "100%",
};

export const READER_BG_CSS: Record<ReaderBackground, string> = {
  dark: "#09090b",
  gray: "#1d1d22",
  light: "#f4f3f0",
};

function readStoredPrefs(): ReaderPrefs {
  if (typeof window === "undefined") return DEFAULT_READER_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_READER_PREFS;
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    const direction: ReadingDirection =
      parsed.direction === "rtl" ? "rtl" : "ltr";
    const width: ReaderWidth =
      parsed.width && parsed.width in READER_WIDTH_CSS ? parsed.width : "720";
    const gap: ReaderGap =
      parsed.gap === 0 ||
      parsed.gap === 4 ||
      parsed.gap === 12 ||
      parsed.gap === 24
        ? parsed.gap
        : 4;
    const background: ReaderBackground =
      parsed.background && parsed.background in READER_BG_CSS
        ? parsed.background
        : "dark";
    const doublePage = Boolean(parsed.doublePage);
    return { direction, width, gap, background, doublePage };
  } catch {
    return DEFAULT_READER_PREFS;
  }
}

export function useReaderPrefs() {
  const [prefs, setPrefs] = useState<ReaderPrefs>(DEFAULT_READER_PREFS);

  useEffect(() => {
    setPrefs(readStoredPrefs());
  }, []);

  const updatePrefs = useCallback((patch: Partial<ReaderPrefs>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      if (canPersistPreferences()) {
        try {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ignorar errores de cuota o modo privado.
        }
      }
      return next;
    });
  }, []);

  return { prefs, updatePrefs };
}
