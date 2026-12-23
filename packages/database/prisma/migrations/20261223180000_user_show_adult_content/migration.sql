-- Add user preference to opt-in to +18 adult content in home/catalog feeds
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "showAdultContent" BOOLEAN NOT NULL DEFAULT false;
