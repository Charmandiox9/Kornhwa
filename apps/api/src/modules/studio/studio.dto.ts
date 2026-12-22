export const WORK_TYPES = ["MANGA", "MANHWA", "MANHUA", "COMIC"] as const;
export const WORK_EDITABLE_STATUSES = [
  "ONGOING",
  "COMPLETED",
  "HIATUS",
  "CANCELLED",
  "DRAFT",
] as const;

export type WorkTypeValue = (typeof WORK_TYPES)[number];
export type EditableWorkStatus = (typeof WORK_EDITABLE_STATUSES)[number];

export type CreateWorkDto = {
  title: string;
  synopsis: string;
  author: string;
  artist?: string | null;
  demography?: string | null;
  category?: string | null;
  contentRating?: string | null;
  releaseYear?: number | null;
  type: WorkTypeValue;
  genres: string[];
  aliases?: string[];
  downloadsEnabled: boolean;
};

export type UpdateWorkDto = {
  title?: string;
  synopsis?: string;
  author?: string | null;
  artist?: string | null;
  type?: WorkTypeValue;
  demography?: string | null;
  category?: string | null;
  contentRating?: string | null;
  releaseYear?: number | null;
  status?: EditableWorkStatus;
  downloadsEnabled?: boolean;
  genres?: string[];
  aliases?: string[];
};

export type CreateChapterDto = { number: string; title: string | null };

export type CreateChaptersBatchDto = {
  chapters: Array<{ number: string; title: string | null }>;
};

export type ReorderDto = {
  revisionId: string;
  version: number;
  pageIds: string[];
};

export type PublishDto = {
  revisionId: string;
  version: number;
  confirmed: boolean;
};

export type SchedulePublishDto = {
  revisionId: string;
  version: number;
  scheduledAt: string;
  timezone?: string;
};

export type BatchPublishItemDto = {
  chapterId: string;
  revisionId: string;
  version: number;
};

export type BatchPublishDto = {
  confirmed: boolean;
  chapters: BatchPublishItemDto[];
};
