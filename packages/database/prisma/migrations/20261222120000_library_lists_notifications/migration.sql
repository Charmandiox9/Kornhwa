-- CreateTable
CREATE TABLE "Favorite" (
    "userId" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Favorite_pkey" PRIMARY KEY ("userId","workId")
);

-- CreateTable
CREATE TABLE "PersonalList" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PersonalList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonalListItem" (
    "listId" TEXT NOT NULL,
    "workId" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PersonalListItem_pkey" PRIMARY KEY ("listId","workId")
);

-- CreateTable
CREATE TABLE "ReadNotification" (
    "userId" TEXT NOT NULL,
    "chapterId" TEXT NOT NULL,
    "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReadNotification_pkey" PRIMARY KEY ("userId","chapterId")
);

-- CreateIndex
CREATE INDEX "Favorite_userId_createdAt_idx" ON "Favorite"("userId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "PersonalList_userId_updatedAt_idx" ON "PersonalList"("userId", "updatedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "PersonalList_userId_name_key" ON "PersonalList"("userId", "name");

-- CreateIndex
CREATE INDEX "PersonalListItem_listId_addedAt_idx" ON "PersonalListItem"("listId", "addedAt" DESC);

-- CreateIndex
CREATE INDEX "ReadNotification_userId_readAt_idx" ON "ReadNotification"("userId", "readAt" DESC);

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalList" ADD CONSTRAINT "PersonalList_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalListItem" ADD CONSTRAINT "PersonalListItem_listId_fkey" FOREIGN KEY ("listId") REFERENCES "PersonalList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonalListItem" ADD CONSTRAINT "PersonalListItem_workId_fkey" FOREIGN KEY ("workId") REFERENCES "Work"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReadNotification" ADD CONSTRAINT "ReadNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReadNotification" ADD CONSTRAINT "ReadNotification_chapterId_fkey" FOREIGN KEY ("chapterId") REFERENCES "Chapter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
