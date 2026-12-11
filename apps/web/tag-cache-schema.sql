-- D1 tag cache for OpenNext (binding NEXT_TAG_CACHE_D1).
-- Table shape required by @opennextjs/cloudflare d1-next-tag-cache:
--   INSERT INTO revalidations (tag, revalidatedAt, stale, expire) VALUES (?, ?, ?, ?)
--   SELECT tag, revalidatedAt, stale, expire FROM revalidations WHERE tag IN (...)
-- Append-only: revalidation writes a new row; readers take the latest row per tag.
CREATE TABLE IF NOT EXISTS revalidations (
  tag TEXT NOT NULL,
  revalidatedAt INTEGER NOT NULL,
  stale INTEGER,
  expire INTEGER
);
CREATE INDEX IF NOT EXISTS idx_revalidations_tag ON revalidations (tag);
