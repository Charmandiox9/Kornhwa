-- CreateEnum
CREATE TYPE "AdminNoteKind" AS ENUM ('NOTE', 'PENDING_IMPORT');

-- CreateEnum
CREATE TYPE "AdminNoteStatus" AS ENUM ('PENDING', 'DONE');

-- CreateTable
CREATE TABLE "AdminNote" (
    "id" TEXT NOT NULL,
    "kind" "AdminNoteKind" NOT NULL DEFAULT 'NOTE',
    "status" "AdminNoteStatus" NOT NULL DEFAULT 'PENDING',
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "linkUrl" TEXT,
    "source" TEXT,
    "sourceId" TEXT,
    "coverUrl" TEXT,
    "workType" TEXT,
    "authorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AdminNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AdminNote_kind_status_createdAt_idx" ON "AdminNote"("kind", "status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AdminNote_source_sourceId_idx" ON "AdminNote"("source", "sourceId");

-- AddForeignKey
ALTER TABLE "AdminNote" ADD CONSTRAINT "AdminNote_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
