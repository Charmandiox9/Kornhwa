-- Enable trigram search extension for fast partial ILIKE queries
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Trigram GIN indexes for partial searches on Work and WorkAlias
CREATE INDEX IF NOT EXISTS "Work_title_trgm_idx" ON "Work" USING GIN ("title" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Work_author_trgm_idx" ON "Work" USING GIN ("author" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Work_artist_trgm_idx" ON "Work" USING GIN ("artist" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "WorkAlias_normalized_trgm_idx" ON "WorkAlias" USING GIN ("normalized" gin_trgm_ops);

-- Index for "newly added" catalog sort
CREATE INDEX IF NOT EXISTS "Work_status_createdAt_id_idx" ON "Work" ("status", "createdAt" DESC, "id" DESC);
