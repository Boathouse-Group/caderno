-- The page metadata of a note (decision 0146): a nullable column with no default, no index and
-- no backfill. PostgreSQL changes only the catalog for it, so the statement holds its lock on
-- "note" for milliseconds, and a lock wait of at most 1 s bounds how long note queries queue
-- behind this migration.
SET LOCAL lock_timeout = '1s';--> statement-breakpoint
ALTER TABLE "note" ADD COLUMN "page_meta" jsonb;--> statement-breakpoint
SET LOCAL lock_timeout TO DEFAULT;
