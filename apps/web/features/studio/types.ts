export type Page = {
  id: string;
  position: number;
  originalName?: string;
  warning?: string;
};
export type PageWarning = {
  id: string;
  position: number;
  warning: string;
};
export type Job = {
  id: string;
  status: string;
  errorCode: string | null;
  errorMessage?: string | null;
  progress?: { done: number; total: number } | null;
} | null;
export type Chapter = {
  id: string;
  number: string;
  title: string | null;
  coverUrl?: string | null;
  status: string;
  currentRevisionId: string | null;
  revisionId: string | null;
  revisionStatus: string;
  version: number;
  scheduledAt?: string | null;
  scheduledTimezone?: string | null;
  pageCount?: number;
  pages: Page[];
  pageWarnings?: PageWarning[];
  job: Job;
};
export type Work = {
  id: string;
  title: string;
  synopsis: string;
  author: string | null;
  artist?: string | null;
  demography?: string | null;
  category?: string | null;
  contentRating?: string | null;
  releaseYear?: number | null;
  aliases?: string[];
  coverUrl?: string | null;
  type: string;
  status: string;
  downloadsEnabled: boolean;
  genres: string[];
  chapters: Chapter[];
};

export type LiveStatusTone =
  | "queued"
  | "paused"
  | "processing"
  | "ready"
  | "published"
  | "failed"
  | "withdrawn"
  | "draft";

export type WithdrawTarget =
  { kind: "work"; work: Work } | { kind: "chapter"; chapter: Chapter } | null;

export type ManhwaWebSearchItem = {
  sourceId: string;
  title: string;
  alternativeTitle: string | null;
  coverUrl: string | null;
  type: string;
  statusLabel: string | null;
  chapterCount: number | null;
  alreadyImported: boolean;
  existingWorkId: string | null;
};

export type ManhwaWebSearchResponse = {
  items: ManhwaWebSearchItem[];
  page: number;
  hasMore: boolean;
};

export type ManhwaWebChapterOption = {
  number: string;
  title: string | null;
  versions: number;
};

export type ManhwaWebWorkPreview = {
  sourceId: string;
  title: string;
  alternativeTitle: string | null;
  synopsis: string;
  author: string;
  artist: string | null;
  type: string;
  demography: string | null;
  contentRating: string | null;
  statusLabel: string | null;
  genres: string[];
  aliases: string[];
  coverUrl: string | null;
  chapters: ManhwaWebChapterOption[];
  unavailableChapterCount: number;
  alreadyImported: boolean;
  existingWorkId: string | null;
};

export type ManhwaWebImportResult = {
  workId: string;
  title: string;
  chaptersQueued: number;
  chapterNumbers: string[];
  coverImported: boolean;
  warnings: string[];
};

export type ToastKind = "success" | "error" | "info" | "warning";

export type StudioToastInput = {
  kind: ToastKind;
  title: string;
  message?: string;
};

export type WorksRefreshReport = {
  checked: number;
  matched: number;
  upToDate: number;
  chaptersQueued: number;
  updated: Array<{
    workId: string;
    title: string;
    sourceId: string;
    matchedBy: "source" | "title";
    addedChapters: string[];
  }>;
  skipped: Array<{ workId: string; title: string; reason: string }>;
  errors: Array<{ workId: string; title: string; reason: string }>;
};
