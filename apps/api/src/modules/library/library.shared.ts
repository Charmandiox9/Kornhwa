import { Prisma } from "@kornhwa/database";
import type { IncomingMessage } from "node:http";
export type CollectionStatus =
  "FOLLOWING" | "PENDING" | "READING" | "COMPLETED" | "ON_HOLD" | "DROPPED";
type WorkStatus =
  "ONGOING" | "COMPLETED" | "HIATUS" | "CANCELLED" | "DRAFT" | "WITHDRAWN";

export const idPattern = /^[a-zA-Z0-9_-]{1,100}$/;
export const COLLECTION_STATUSES = new Set<CollectionStatus>([
  "FOLLOWING",
  "PENDING",
  "READING",
  "COMPLETED",
  "ON_HOLD",
  "DROPPED",
]);

export const visible = {
  status: { notIn: ["DRAFT", "WITHDRAWN"] as WorkStatus[] },
};
export const published = {
  status: "PUBLISHED" as const,
  currentRevision: {
    is: { status: "PUBLISHED" as const, pageCount: { gt: 0 } },
  },
};

export const progressSelect = {
  workId: true,
  chapterId: true,
  pageId: true,
  position: true,
  pageOffset: true,
  version: true,
  updatedAt: true,
} as const;

type ProgressRow = Prisma.ReadingProgressGetPayload<{
  select: typeof progressSelect;
}>;

export const formatProgress = (row: Omit<ProgressRow, "workId">) => ({
  chapterId: row.chapterId,
  pageId: row.pageId,
  position: row.position.toString(),
  pageOffset: row.pageOffset?.toString() ?? null,
  version: row.version,
  updatedAt: row.updatedAt.toISOString(),
});

export const formatProgressWithWork = (row: ProgressRow) => ({
  workId: row.workId,
  ...formatProgress(row),
});

export function parsePagination(req: IncomingMessage, defaultLimit = 24) {
  const url = new URL(req.url ?? "/", "http://localhost");
  const limitRaw = Number.parseInt(
    url.searchParams.get("limit") ?? String(defaultLimit),
    10,
  );
  const limit = Number.isFinite(limitRaw)
    ? Math.max(1, Math.min(100, limitRaw))
    : defaultLimit;
  const offsetRaw = Number.parseInt(url.searchParams.get("offset") ?? "0", 10);
  const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
  return { limit, offset, url };
}
