export type UpsertCollectionDto = { status?: unknown; note?: unknown };

export type BatchCollectionDto = {
  workIds?: unknown;
  action?: unknown;
  status?: unknown;
};

export type ImportLibraryDto = {
  collection?: unknown;
  favorites?: unknown;
};

export type PersonalListNameDto = { name?: unknown };

export type UpsertRatingDto = { score?: unknown };

export type UpdateProgressDto = {
  chapterId?: unknown;
  pageId?: unknown;
  position?: unknown;
  pageOffset?: unknown;
  version?: unknown;
};
