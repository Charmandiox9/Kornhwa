-- AlterEnum
ALTER TYPE "CollectionStatus" ADD VALUE IF NOT EXISTS 'READING';

-- AlterTable
ALTER TABLE "Collection" ADD COLUMN IF NOT EXISTS "note" TEXT;
