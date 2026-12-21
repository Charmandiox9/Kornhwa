-- AlterTable
ALTER TABLE "ChapterRevision"
  ADD COLUMN IF NOT EXISTS "scheduledAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "scheduledById" TEXT,
  ADD COLUMN IF NOT EXISTS "scheduledTimezone" TEXT;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ChapterRevision_status_scheduledAt_idx"
  ON "ChapterRevision"("status", "scheduledAt");
