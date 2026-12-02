-- The plain text of a note for search excerpts (decision 0148): a nullable column with no
-- default, no index and no backfill, and a trigger that sets it to null on every update that
-- changes the content and leaves the plain text as it was. A write of the previous release, a
-- rollback or a rolling update, names no plain text, so the trigger clears the text of the
-- content it replaces. Each statement holds its lock on "note" for milliseconds, so a lock wait of
-- at most 1 s bounds how long note queries queue behind this migration.
SET LOCAL lock_timeout = '1s';--> statement-breakpoint
ALTER TABLE "note" ADD COLUMN "plain_text" text;--> statement-breakpoint
CREATE FUNCTION "note_plain_text_clear"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.content IS DISTINCT FROM OLD.content AND NEW.plain_text IS NOT DISTINCT FROM OLD.plain_text THEN
		NEW.plain_text := NULL;
	END IF;
	RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "note_plain_text_clear" BEFORE UPDATE OF "content" ON "note" FOR EACH ROW EXECUTE FUNCTION "note_plain_text_clear"();--> statement-breakpoint
SET LOCAL lock_timeout TO DEFAULT;
