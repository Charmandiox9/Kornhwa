-- AlterTable
ALTER TABLE "Page"
  ADD COLUMN IF NOT EXISTS "originalName" TEXT;
