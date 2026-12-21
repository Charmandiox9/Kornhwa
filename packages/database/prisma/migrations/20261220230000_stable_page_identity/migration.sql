-- Page row IDs are revision scoped. Copying a page into a new revision preserves stableId.
ALTER TABLE "Page" ADD COLUMN "stableId" TEXT;
UPDATE "Page" SET "stableId" = "id" WHERE "stableId" IS NULL;
ALTER TABLE "Page" ALTER COLUMN "stableId" SET NOT NULL;
CREATE UNIQUE INDEX "Page_revisionId_stableId_key" ON "Page"("revisionId", "stableId");

ALTER TABLE "Page" ADD CONSTRAINT "Page_position_positive_check" CHECK ("position" > 0);
ALTER TABLE "ReadingProgress" ADD CONSTRAINT "ReadingProgress_position_range_check" CHECK ("position" >= 0 AND "position" <= 1);
