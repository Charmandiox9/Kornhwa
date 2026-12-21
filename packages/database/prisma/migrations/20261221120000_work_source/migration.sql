-- AlterTable
ALTER TABLE "Work"
  ADD COLUMN IF NOT EXISTS "source" VARCHAR(40),
  ADD COLUMN IF NOT EXISTS "sourceId" VARCHAR(200);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Work_source_sourceId_key" ON "Work"("source", "sourceId");
