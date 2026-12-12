import { sql, type SQL } from 'drizzle-orm';

/**
 * Text for PostgreSQL's default text-search parser. Closed HTML comments become a space (the
 * parser indexes no word inside them), and every other `<!--` gets a U+0003 after its `<`.
 * `ts_headline` keeps the U+0003 in its output; remove it with `withoutSearchMarks`.
 * The triggers `note_search_set` (migration 0023) and `note_text_words_set` (migration 0030) set
 * `note.search` and `note.text_words` with the same expression: change the three together, in a
 * new migration.
 */
export function searchText(text: SQL): SQL {
	return sql`replace(regexp_replace(${text}, '<!--.*?-->', ' ', 'g'), '<!--', '<' || chr(3) || '!--')`;
}

/** Text from `ts_headline` over `searchText`, back as the note has it. */
export function withoutSearchMarks(text: SQL): SQL {
	return sql`replace(${text}, chr(3), '')`;
}

/**
 * What a search in a mounted folder matches and ranks: the words of `shown`, the path the person
 * sees, then those of the text. `textWords` is `note.text_words`; a note stored before that column
 * has its text parsed here until the background job fills it (`fillTextWords`). Each part has a
 * space before it, as in the trigger: at the very start PostgreSQL reads `~500` as a file name, and
 * after a space as the word `500`.
 */
export function mountWords(shown: SQL, note: { content: SQL; textWords: SQL }): SQL {
	const words = (text: SQL) => sql`to_tsvector('simple', ${searchText(sql`' ' || ${text}`)})`;
	return sql`${words(shown)} || coalesce(${note.textWords}, ${words(note.content)})`;
}
