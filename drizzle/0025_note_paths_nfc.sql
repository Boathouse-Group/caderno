-- Note and folder paths are stored in Unicode NFC, and a note path ends in `.md` in lower case
-- (decision 0137). Paths stored before the rule take that form. A folder (a row, or only the
-- folder part of notes) whose new form is already a folder, or holds a folder or a note, of the
-- same owner takes " (2)", " (3)"… after its name, so nothing moves into another folder (a
-- private or shared one included). A live note whose new path a live note has takes the same
-- suffix. Running it again changes nothing. It ends with one notice that holds two numbers and
-- no path, owner or id: the note and folder paths it changed, and the names that took a suffix
-- (the migration connection of the app logs a notice that starts with `caderno-migration: `).
DO $$
DECLARE
	r record;
	segments text[];
	old_prefix text;
	base text;
	ext text;
	target text;
	n int;
	changed int;
	renamed int := 0;
BEGIN
	-- Every path in another form changes, and none in the form changes (the rounds below touch
	-- only paths that hold a segment in another form), so the numbers are known before the rounds.
	SELECT
		(SELECT count(*) FROM folder WHERE path IS NOT NFC NORMALIZED)
		+ (SELECT count(*) FROM note
			WHERE path IS NOT NFC NORMALIZED OR (path ~* '\.md$' AND path !~ '\.md$'))
	INTO changed;

	-- Folders, from the first segment in another form: a folder row (seen as the folder part of
	-- `<path>/x`) or the folder part of a note with no row there (a note in the recycle bin of a
	-- deleted folder, mostly). That folder takes its new name and carries every folder row and
	-- note below it. Each round leaves one folder fewer in another form.
	LOOP
		SELECT s.owner_id, s.path INTO r FROM (
			SELECT owner_id, path || '/x' AS path FROM folder WHERE path IS NOT NFC NORMALIZED
			UNION ALL
			SELECT owner_id, path FROM note
			WHERE path IS NOT NFC NORMALIZED
				AND position('/' in path) > 0
				AND regexp_replace(path, '/[^/]*$', '') IS NOT NFC NORMALIZED
		) AS s
		LIMIT 1;
		EXIT WHEN NOT FOUND;
		segments := string_to_array(r.path, '/');
		old_prefix := NULL;
		FOR i IN 1 .. array_length(segments, 1) - 1 LOOP
			old_prefix := CASE WHEN i = 1 THEN segments[i] ELSE old_prefix || '/' || segments[i] END;
			EXIT WHEN segments[i] IS NOT NFC NORMALIZED;
		END LOOP;
		base := normalize(old_prefix, NFC);
		target := base;
		n := 1;
		WHILE EXISTS (
			SELECT 1 FROM folder
			WHERE owner_id = r.owner_id AND (path = target OR starts_with(path, target || '/'))
		) OR EXISTS (
			SELECT 1 FROM note WHERE owner_id = r.owner_id AND starts_with(path, target || '/')
		) LOOP
			n := n + 1;
			target := base || ' (' || n || ')';
		END LOOP;
		IF n > 1 THEN renamed := renamed + 1; END IF;
		UPDATE folder SET path = target || substr(path, length(old_prefix) + 1)
		WHERE owner_id = r.owner_id
			AND (path = old_prefix OR starts_with(path, old_prefix || '/'));
		UPDATE note SET path = target || substr(path, length(old_prefix) + 1)
		WHERE owner_id = r.owner_id AND starts_with(path, old_prefix || '/');
	END LOOP;

	-- Note names: NFC, and `.md` in lower case. Only live notes need a free path.
	FOR r IN
		SELECT id, owner_id, path, deleted_at FROM note
		WHERE path IS NOT NFC NORMALIZED OR (path ~* '\.md$' AND path !~ '\.md$')
		ORDER BY owner_id, path
	LOOP
		IF r.path ~* '\.md$' THEN
			base := left(normalize(r.path, NFC), -3);
			ext := '.md';
		ELSE
			base := normalize(r.path, NFC);
			ext := '';
		END IF;
		target := base || ext;
		n := 1;
		WHILE r.deleted_at IS NULL AND EXISTS (
			SELECT 1 FROM note
			WHERE owner_id = r.owner_id AND path = target AND deleted_at IS NULL AND id <> r.id
		) LOOP
			n := n + 1;
			target := base || ' (' || n || ')' || ext;
		END LOOP;
		IF n > 1 THEN renamed := renamed + 1; END IF;
		UPDATE note SET path = target WHERE id = r.id;
	END LOOP;

	-- History and milestones only record paths: the same form, with no place to keep free.
	UPDATE note_version
	SET path = regexp_replace(normalize(path, NFC), '\.md$', '.md', 'i')
	WHERE path IS NOT NFC NORMALIZED OR (path ~* '\.md$' AND path !~ '\.md$');
	UPDATE user_milestone
	SET first_agent_note_path = regexp_replace(normalize(first_agent_note_path, NFC), '\.md$', '.md', 'i')
	WHERE first_agent_note_path IS NOT NFC NORMALIZED
		OR (first_agent_note_path ~* '\.md$' AND first_agent_note_path !~ '\.md$');

	IF changed > 0 OR renamed > 0 THEN
		RAISE NOTICE 'caderno-migration: note and folder paths: % changed, % renamed to a free name',
			changed, renamed;
	END IF;
END $$;
