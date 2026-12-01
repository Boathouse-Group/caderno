import { sql, type SQL } from 'drizzle-orm';

/**
 * Text for PostgreSQL's default text-search parser. Closed HTML comments become a space (the
 * parser indexes no word inside them), and every other `<!--` gets a U+0003 after its `<`.
 * `ts_headline` keeps the U+0003 in its output; remove it with `withoutSearchMarks`.
 * The trigger `note_search_set` (migration 0023) sets `note.search` with the same expression:
 * change both together, in a new migration.
 */
export function searchText(text: SQL): SQL {
	return sql`replace(regexp_replace(${text}, '<!--.*?-->', ' ', 'g'), '<!--', '<' || chr(3) || '!--')`;
}

/** Text from `ts_headline` over `searchText`, back as the note has it. */
export function withoutSearchMarks(text: SQL): SQL {
	return sql`replace(${text}, chr(3), '')`;
}
