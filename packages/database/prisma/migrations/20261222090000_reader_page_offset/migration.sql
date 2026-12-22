ALTER TABLE "ReadingProgress" ADD COLUMN "pageOffset" DECIMAL(6,5) CHECK ("pageOffset" BETWEEN 0 AND 1);
