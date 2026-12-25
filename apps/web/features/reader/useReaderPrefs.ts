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
  paged: boolean;
  fitScreen: boolean;
  gestures: boolean;
  nightMode: boolean;
  brightness: number;
  zoom: number;
  autoNextChapter: boolean;
  swipeChapters: boolean;
  askMarkPrevious: boolean;
};

const STORAGE_KEY = "kornhwa:reader-prefs:v1";
const CONSENT_KEY = "kornhwa:cookie-consent:v1";

function canPersistPreferences(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const raw = window.localStorage.getItem(CONSENT_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { preferences?: boolean };
    return parsed.preferences === true;
  } catch {
    return false;
  }
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
  direction: "ltr",
  width: "720",
  gap: 4,
  background: "dark",
  doublePage: false,
  paged: false,
  fitScreen: false,
  gestures: true,
  nightMode: false,
  brightness: 100,
  zoom: 100,
  autoNextChapter: false,
  swipeChapters: false,
  askMarkPrevious: true,
};

export function defaultPrefsForWorkType(workType?: string): ReaderPrefs {
  switch (workType?.toUpperCase()) {
    case "MANGA":
      return {
        ...DEFAULT_READER_PREFS,
        paged: true,
        doublePage: true,
        direction: "rtl",
      };
    case "COMIC":
      return {
        ...DEFAULT_READER_PREFS,
        paged: true,
        doublePage: false,
        direction: "ltr",
      };
    default:
      return { ...DEFAULT_READER_PREFS };
  }
}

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

function parsePrefs(raw: string): ReaderPrefs {
  const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
  const direction: ReadingDirection =
    parsed.direction === "rtl" ? "rtl" : "ltr";
  const width: ReaderWidth =
    parsed.width && Object.hasOwn(READER_WIDTH_CSS, parsed.width)
      ? parsed.width
      : "720";
  const gap: ReaderGap =
    parsed.gap === 0 ||
    parsed.gap === 4 ||
    parsed.gap === 12 ||
    parsed.gap === 24
      ? parsed.gap
      : 4;
  const background: ReaderBackground =
    parsed.background && Object.hasOwn(READER_BG_CSS, parsed.background)
      ? parsed.background
      : "dark";
  const doublePage = parsed.doublePage === true;
  const brightness =
    typeof parsed.brightness === "number" && Number.isFinite(parsed.brightness)
      ? Math.max(50, Math.min(100, Math.round(parsed.brightness)))
      : 100;
  const zoom =
    typeof parsed.zoom === "number" && Number.isFinite(parsed.zoom)
      ? Math.max(50, Math.min(200, Math.round(parsed.zoom)))
      : 100;
  return {
    direction,
    width,
    gap,
    background,
    doublePage,
    paged: typeof parsed.paged === "boolean" ? parsed.paged : false,
    fitScreen: parsed.fitScreen === true,
    gestures: typeof parsed.gestures === "boolean" ? parsed.gestures : true,
    nightMode: parsed.nightMode === true,
    brightness,
    zoom,
    autoNextChapter: parsed.autoNextChapter === true,
    swipeChapters: parsed.swipeChapters === true,
    askMarkPrevious:
      typeof parsed.askMarkPrevious === "boolean"
        ? parsed.askMarkPrevious
        : true,
  };
}

function load(key: string) {
  if (!canPersistPreferences()) return null;
  try {
    const raw = localStorage.getItem(key);
    return raw ? parsePrefs(raw) : null;
  } catch {
    return null;
  }
}
function store(key: string, value: ReaderPrefs | null) {
  if (!canPersistPreferences()) return;
  try {
    if (value) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    /* Las preferencias siguen activas en memoria. */
  }
}

export function useReaderPrefs(workId?: string, workType?: string) {
  const key = workId ? STORAGE_KEY + ":" + workId : STORAGE_KEY;
  const normalizedType = workType ?? "";
  const [state, setState] = useState<{
    key: string;
    workType: string;
    global: ReaderPrefs;
    local: ReaderPrefs | null;
  }>(() => ({
    key: "",
    workType: "",
    global: defaultPrefsForWorkType(workType),
    local: null,
  }));
  useEffect(() => {
    const typeDefaults = defaultPrefsForWorkType(workType);
    setState({
      key,
      workType: normalizedType,
      global: load(STORAGE_KEY) ?? typeDefaults,
      local: key !== STORAGE_KEY ? load(key) : null,
    });
  }, [key, workType, normalizedType]);
  const prefs = state.local ?? state.global;
  const updatePrefs = useCallback(
    (patch: Partial<ReaderPrefs>) => {
      const next = { ...prefs, ...patch };
      store(state.local ? key : STORAGE_KEY, next);
      setState((prev) => ({
        ...prev,
        [prev.local ? "local" : "global"]: next,
      }));
    },
    [prefs, key, state.local],
  );
  const updateWorkPrefs = useCallback(
    (patch: Partial<ReaderPrefs>) => {
      if (!workId) {
        updatePrefs(patch);
        return;
      }
      const next = { ...prefs, ...patch };
      store(key, next);
      setState((prev) => ({ ...prev, local: next }));
    },
    [workId, updatePrefs, prefs, key],
  );
  const setPerWork = useCallback(
    (enabled: boolean) => {
      if (!workId) return;
      const local = enabled ? prefs : null;
      store(key, local);
      setState((prev) => ({ ...prev, local }));
    },
    [prefs, key, workId],
  );
  return {
    prefs,
    updatePrefs,
    updateWorkPrefs,
    perWork: !!state.local,
    setPerWork,
    ready: state.key === key && state.workType === normalizedType,
  };
}
