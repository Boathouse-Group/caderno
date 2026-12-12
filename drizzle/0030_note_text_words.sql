-- The words of a note's text without its path (decision 0154): a nullable column with no default
-- and no index, and a trigger that sets it on every insert and on every update that sets content
-- or text_words. The space before the text makes its first word read as any other: at the very
-- start the parser takes a ~ as the start of a file name. The trigger also sets it for a write of
-- the previous release, which does not name it. No statement reads or rewrites the table: each
-- holds its lock on "note" for milliseconds, so a lock wait of at most 1 s bounds how long note
-- queries queue behind this migration. Existing rows have null until their next write or the
-- background job's fill, which sets text_words to null and so runs the trigger.
SET LOCAL lock_timeout = '1s';--> statement-breakpoint
ALTER TABLE "note" ADD COLUMN "text_words" "tsvector";--> statement-breakpoint
CREATE FUNCTION "note_text_words_set"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	NEW.text_words := to_tsvector('simple', replace(regexp_replace(' ' || coalesce(NEW.content, ''), '<!--.*?-->', ' ', 'g'), '<!--', '<' || chr(3) || '!--'));
	RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "note_text_words_set" BEFORE INSERT OR UPDATE OF "content", "text_words" ON "note" FOR EACH ROW EXECUTE FUNCTION "note_text_words_set"();--> statement-breakpoint
SET LOCAL lock_timeout TO DEFAULT;
