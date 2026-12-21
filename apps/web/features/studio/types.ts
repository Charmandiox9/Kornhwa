export type Page = {
  id: string;
  position: number;
  originalName?: string;
  warning?: string;
};
export type Job = {
  id: string;
  status: string;
  errorCode: string | null;
  progress?: { done: number; total: number } | null;
} | null;
export type Chapter = {
  id: string;
  number: string;
  title: string | null;
  status: string;
  currentRevisionId: string | null;
  revisionId: string | null;
  revisionStatus: string;
  version: number;
  pages: Page[];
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
  | "processing"
  | "ready"
  | "published"
  | "failed"
  | "withdrawn"
  | "draft";

export type WithdrawTarget =
  { kind: "work"; work: Work } | { kind: "chapter"; chapter: Chapter } | null;
