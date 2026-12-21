-- AlterTable
ALTER TABLE "Work"
  ADD COLUMN IF NOT EXISTS "featured" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Work_featured_status_updatedAt_idx"
  ON "Work"("featured", "status", "updatedAt" DESC);
