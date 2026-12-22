export type LibraryUser = {
  id: string;
  name?: string | null;
  roles?: string[];
};

export type CollectionStatus =
  "FOLLOWING" | "PENDING" | "READING" | "COMPLETED" | "ON_HOLD" | "DROPPED";

export type WorkType = "MANGA" | "MANHWA" | "MANHUA" | "COMIC";
export type WorkStatus = "ONGOING" | "COMPLETED" | "HIATUS" | "CANCELLED";

export type ChapterSummary = {
  id: string;
  title: string | null;
  number: string;
  publishedAt: string;
  editorialOrder?: number;
  coverUrl?: string | null;
};

export type WorkSummary = {
  id: string;
  title: string;
  author: string | null;
  artist?: string | null;
  demography?: string | null;
  category?: string | null;
  contentRating?: string | null;
  releaseYear?: number | null;
  aliases?: string[];
  coverUrl?: string | null;
  synopsis: string;
  type: string;
  status?: string;
  genres: string[];
  downloadsEnabled?: boolean;
  featured?: boolean;
  cover: string;
  chapterCount?: number;
  latestChapterCoverUrl?: string | null;
  chapters: ChapterSummary[];
};

export type ReaderPage = {
  id: string;
  stableId?: string;
  width: number;
  height: number;
};

export type ChapterDetail = ChapterSummary & {
  work: {
    id: string;
    title: string;
    type?: string;
    coverUrl?: string | null;
  };
  prevChapterId?: string | null;
  nextChapterId?: string | null;
  pages: ReaderPage[];
};

export type ReadingProgress = {
  chapterId: string;
  pageId: string;
  position: string;
  pageOffset?: string | null;
  version: number;
  updatedAt: string;
};

export type LibraryWorkState = {
  savedChapter?: Pick<ChapterSummary, "id" | "number"> | null;
  nextUnreadChapter?: Pick<ChapterSummary, "id" | "number"> | null;
  collection: { status: CollectionStatus; updatedAt: string } | null;
  progress: ReadingProgress | null;
  readChapterIds: string[];
};

export type CollectionEntry = {
  workId: string;
  status: CollectionStatus;
  note?: string | null;
  updatedAt: string;
  work: {
    id: string;
    title: string;
    type: string;
    status: string;
    cover: string | null;
    coverUrl?: string | null;
    latestChapter: {
      id: string;
      number: string;
      title: string | null;
      publishedAt: string;
    } | null;
  };
  chapterCount?: number;
  readCount?: number;
  nextUnreadChapter?: {
    id: string;
    number: string;
    title: string | null;
  } | null;
  progress: ReadingProgress | null;
};
