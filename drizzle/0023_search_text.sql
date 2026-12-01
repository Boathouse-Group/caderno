-- The search column becomes a plain column that a trigger sets on every insert and on every
-- update that sets path, content or search (decision 0141). No statement reads or rewrites the table, and the index stays: each holds its
-- lock on "note" for milliseconds, so a lock wait of at most 1 s bounds how long note queries
-- queue behind this migration. Existing rows keep the value they have until their next write.
SET LOCAL lock_timeout = '1s';--> statement-breakpoint
CREATE FUNCTION "note_search_set"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	NEW.search := to_tsvector('simple', replace(regexp_replace(coalesce(NEW.path, '') || ' ' || coalesce(NEW.content, ''), '<!--.*?-->', ' ', 'g'), '<!--', '<' || chr(3) || '!--'));
	RETURN NEW;
END
$$;--> statement-breakpoint
ALTER TABLE "note" ALTER COLUMN "search" DROP EXPRESSION;--> statement-breakpoint
CREATE TRIGGER "note_search_set" BEFORE INSERT OR UPDATE OF "path", "content", "search" ON "note" FOR EACH ROW EXECUTE FUNCTION "note_search_set"();--> statement-breakpoint
SET LOCAL lock_timeout TO DEFAULT;
