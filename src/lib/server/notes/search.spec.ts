import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { note } from '#lib/server/db/schema.ts';
import { searchText } from '#lib/server/db/search-text.ts';
import { NoteError, siteScope, type Scope } from './scope';
import * as notes from './service';
import { startSession } from './session';

let userId: string;
let site: Scope;

beforeEach(async () => {
	userId = await createUser();
	site = siteScope(userId);
});

const found = async (query: string) => (await notes.searchNotes(site, query)).map((h) => h.path);

describe('what search finds', () => {
	it('finds words, phrases, words in markdown and next to < and >, and paths', async () => {
		await notes.writeNote(
			site,
			'Projects/Garden plan.md',
			'# Spring **tomatoes**\n\nPlant the [basil](https://example.test) by `the wall`.\n\n- [ ] water <wet> sand, cost<price\n\n```\nsoil = 3\n```\n'
		);
		await notes.writeNote(site, 'other.md', 'Nothing in common.');
		expect(await found('tomatoes')).toEqual(['Projects/Garden plan.md']);
		expect(await found('"plant the basil"')).toEqual(['Projects/Garden plan.md']);
		expect(await found('wall soil')).toEqual(['Projects/Garden plan.md']);
		expect(await found('water sand cost price')).toEqual(['Projects/Garden plan.md']);
		expect(await found('garden')).toEqual(['Projects/Garden plan.md']);
		expect(await found('Garden plan.md')).toEqual(['Projects/Garden plan.md']);
	});

	it('leaves out the words inside an HTML comment and finds every other word', async () => {
		await notes.writeNote(site, 'c.md', 'shown <!-- hidden --> also\n\nlast <!-- open tail');
		expect(await found('shown also last')).toEqual(['c.md']);
		expect(await found('hidden')).toEqual([]);
		const [hit] = await notes.searchNotes(site, 'tail');
		expect(hit.path).toBe('c.md');
		expect(hit.excerpt).toContain('<!-- open **tail**');
	});

	it('refuses search text longer than the limit', async () => {
		await expect(notes.searchNotes(site, 'a '.repeat(notes.MAX_SEARCH_CHARS))).rejects.toSatisfy(
			(err) => err instanceof NoteError && err.code === 'invalid_request'
		);
	});

	it('counts characters, so 600 emoji pass the limit', async () => {
		await notes.writeNote(site, 'emoji.md', 'plain text');
		await expect(notes.searchNotes(site, '😀'.repeat(600))).resolves.toEqual([]);
	});

	it('cuts a start_session topic to the limit and still finds a matching note', async () => {
		await notes.writeNote(site, 'Projects/Garden plan.md', 'Plant the tomatoes by the wall.');
		const topic = `tomatoes${' '.repeat(notes.MAX_SEARCH_CHARS)}absent`;
		const session = await startSession(site, topic);
		expect(session.folder).toBeNull();
		expect(session.hits.map((h) => h.path)).toEqual(['Projects/Garden plan.md']);
	});
});

describe('the search column', () => {
	// Its words differ between the plain text and `searchText`, so the stored value shows which
	// expression set it.
	const content = 'one <a <!-- -->> two';
	/** The stored value, the value `searchText` gives, and the value of the plain text. */
	async function stored(path: string) {
		const [row] = await db
			.select({
				search: sql<string>`${note.search}::text`,
				expected: sql<string>`to_tsvector('simple', ${searchText(sql`path || ' ' || content`)})::text`,
				plain: sql<string>`to_tsvector('simple', path || ' ' || content)::text`
			})
			.from(note)
			.where(and(eq(note.ownerId, userId), eq(note.path, path)));
		return row;
	}

	it('is set from searchText on a write of the text, whatever the write gives it', async () => {
		await notes.writeNote(site, 's.md', content);
		const created = await stored('s.md');
		expect(created.plain).not.toBe(created.expected);
		expect(created.search).toBe(created.expected);

		await notes.moveNote(site, 's.md', 't.md');
		const moved = await stored('t.md');
		expect(moved.search).toBe(moved.expected);
		expect(moved.search).toContain("'t.md'");

		const row = and(eq(note.ownerId, userId), eq(note.path, 't.md'));
		await db
			.update(note)
			.set({ content: `${content} three`, search: sql`to_tsvector('simple', 'other')` })
			.where(row);
		const updated = await stored('t.md');
		expect(updated.search).toBe(updated.expected);
		expect(updated.search).toContain("'three'");

		await db
			.update(note)
			.set({ search: sql`to_tsvector('simple', 'other')` })
			.where(row);
		expect((await stored('t.md')).search).toBe(updated.expected);
	});

	it('is set on an insert that does not name it', async () => {
		await db.execute(
			sql`insert into note (owner_id, path, content) values (${userId}, 'raw.md', ${content})`
		);
		const inserted = await stored('raw.md');
		expect(inserted.search).toBe(inserted.expected);
	});
});
