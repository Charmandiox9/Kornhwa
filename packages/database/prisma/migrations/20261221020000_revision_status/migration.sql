ALTER TABLE "ChapterRevision" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "status" "ChapterStatus" NOT NULL DEFAULT 'DRAFT';
ALTER TABLE "Page" ADD COLUMN "warning" TEXT;
UPDATE "ChapterRevision" r SET "status" = c."status"
FROM "Chapter" c WHERE c."currentRevisionId" = r."id";
CREATE INDEX "Job_revisionId_createdAt_idx" ON "Job"("revisionId","createdAt" DESC);
