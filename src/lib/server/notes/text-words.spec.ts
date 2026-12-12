import { and, eq, isNull, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { note, operationRun } from '#lib/server/db/schema.ts';
import { searchText } from '#lib/server/db/search-text.ts';
import { fillTextWords, resetTextWordsFill, TEXT_WORDS_RUN } from './reparse';
import { siteScope, type Scope } from './scope';
import * as notes from './service';

// Its words differ with and without `searchText` and the space before it, so the stored value shows
// which expression set it.
const content = '~500 one <a <!-- -->> two';

let userId: string;
let site: Scope;

beforeEach(async () => {
	userId = await createUser();
	site = siteScope(userId);
});

/** The stored words of the text of the person's notes, with what `searchText` gives. */
function stored() {
	return db
		.select({
			path: note.path,
			words: sql<string | null>`${note.textWords}::text`,
			expected: sql<string>`to_tsvector('simple', ${searchText(sql`' ' || content`)})::text`,
			plain: sql<string>`to_tsvector('simple', ' ' || content)::text`,
			atStart: sql<string>`to_tsvector('simple', ${searchText(sql`content`)})::text`
		})
		.from(note)
		.where(eq(note.ownerId, userId))
		.orderBy(note.path);
}

/** Takes the words of the text from the person's notes, as if stored before the column. */
async function withoutTextWords(): Promise<void> {
	await db.transaction(async (tx) => {
		await tx.execute(sql`alter table note disable trigger note_text_words_set`);
		await tx.update(note).set({ textWords: null }).where(eq(note.ownerId, userId));
		await tx.execute(sql`alter table note enable trigger note_text_words_set`);
	});
}

describe('the words of the text', () => {
	it('are set from searchText on a write of the text, whatever the write gives them', async () => {
		await notes.writeNote(site, 'Folder/s.md', content);
		const [created] = await stored();
		expect(created.plain).not.toBe(created.expected);
		expect(created.atStart).not.toBe(created.expected);
		expect(created.words).toContain("'500'");
		expect(created.words).toBe(created.expected);

		await db
			.update(note)
			.set({ content: `${content} three`, textWords: sql`to_tsvector('simple', 'other')` })
			.where(eq(note.ownerId, userId));
		const [updated] = await stored();
		expect(updated.words).toBe(updated.expected);
		expect(updated.words).toContain("'three'");

		await db.update(note).set({ textWords: null }).where(eq(note.ownerId, userId));
		expect((await stored())[0].words).toBe(updated.expected);
	});

	it('are set by a write that does not name them, as one of an earlier release', async () => {
		await db.execute(
			sql`insert into note (owner_id, path, content) values (${userId}, 'raw.md', ${content})`
		);
		expect((await stored())[0].words).toBe((await stored())[0].expected);
		await db.execute(
			sql`update note set content = 'four five', version = version + 1 where owner_id = ${userId}`
		);
		expect((await stored())[0].words).toBe("'five':2 'four':1");
	});

	it('stay as they are on a write that leaves the text', async () => {
		await notes.writeNote(site, 'Folder/s.md', content);
		const [before] = await stored();
		await notes.moveNote(site, 'Folder/s.md', 'Other/t.md');
		await notes.renameFolder(site, 'Other', 'Renamed');
		const [moved] = await stored();
		expect(moved).toEqual({ ...before, path: 'Renamed/t.md' });
		await withoutTextWords();
		await notes.moveNote(site, 'Renamed/t.md', 't.md');
		expect((await stored())[0].words).toBeNull();
	});
});

it('changes do not read the words of the text back', () => {
	expect(Object.keys(notes.noteColumns)).toContain('search');
	expect(Object.keys(notes.noteColumns)).not.toContain('textWords');
});

describe('the fill of the words of the text', () => {
	/** A new process with no record of the fill, where the notes of other tests have their words. */
	async function freshFill(): Promise<void> {
		await db.update(note).set({ textWords: null }).where(isNull(note.textWords));
		await db.delete(operationRun).where(eq(operationRun.kind, TEXT_WORDS_RUN));
		resetTextWordsFill();
	}
	const runs = () => db.$count(operationRun, eq(operationRun.kind, TEXT_WORDS_RUN));
	/** Each note as it is, but the words of its text. */
	const others = () =>
		db.execute<Record<string, unknown>>(
			sql`select to_jsonb(note) - 'text_words' as row from note where owner_id = ${userId} order by id`
		);

	beforeEach(async () => {
		for (const name of ['a', 'b', 'c', 'd', 'e']) {
			await notes.writeNote(site, `${name}.md`, `${content} ${name}`);
		}
		await notes.deleteNote(site, 'e.md');
		await freshFill();
	});

	it('stores them in batches, in the recycle bin too, and changes nothing else', async () => {
		await withoutTextWords();
		const before = await others();
		expect(await fillTextWords({ batch: 2 })).toEqual({ filled: 5, done: true });
		for (const row of await stored()) expect(row.words).toBe(row.expected);
		expect(await others()).toEqual(before);
		expect(await runs()).toBe(1);

		// No later pass looks again, in this process or a new one.
		await withoutTextWords();
		expect(await fillTextWords()).toEqual({ filled: 0, done: true });
		resetTextWordsFill();
		expect(await fillTextWords()).toEqual({ filled: 0, done: true });
		expect(await runs()).toBe(1);
	});

	it('takes at most a number of notes and of bytes at a time, and at least one note', async () => {
		/** The notes of each batch, in order of size: the rows of one statement share their `xmin`. */
		const batches = async () => {
			const rows = await db.execute<{ names: string }>(
				sql`select string_agg(path, ' ' order by path) as names from note where owner_id = ${userId} group by xmin::text`
			);
			return rows.map((row) => row.names.split(' ').length).sort();
		};
		await withoutTextWords();
		await fillTextWords({ batch: 2 });
		expect(await batches()).toEqual([1, 2, 2]);

		// Each note has the same size, so the batches do not depend on the order of the ids.
		const [{ size }] = await db.execute<{ size: number }>(
			sql`select max(size_bytes) as size from note where owner_id = ${userId}`
		);
		for (const [batchBytes, expected] of [
			[size * 3, [2, 3]],
			[size * 3 - 1, [1, 2, 2]],
			[1, [1, 1, 1, 1, 1]]
		] as const) {
			await freshFill();
			await withoutTextWords();
			expect(await fillTextWords({ batchBytes })).toEqual({ filled: 5, done: true });
			expect(await batches(), String(batchBytes)).toEqual(expected);
		}
	});

	it('takes 20 notes or 1 MB at a time', async () => {
		const sizes = async () => {
			const rows = await db.execute<{ notes: number; kb: number }>(
				sql`select count(*)::int as notes, (sum(size_bytes) / 1024)::int as kb from note
					where owner_id = ${userId} and path like 'Big/%' group by xmin::text order by 1`
			);
			return rows.map((row) => [row.notes, row.kb]);
		};
		const add = async (count: number, text: string) => {
			await db.delete(note).where(eq(note.ownerId, userId));
			const values = Array.from({ length: count }, (_, i) => ({
				ownerId: userId,
				path: `Big/${i}.md`,
				content: text
			}));
			await db.insert(note).values(values);
			await freshFill();
			await withoutTextWords();
		};
		await add(6, 'a '.repeat(128 * 1024));
		await fillTextWords({ budgetMs: 60_000 });
		expect(await sizes()).toEqual([
			[2, 512],
			[4, 1024]
		]);
		await add(25, 'a '.repeat(512));
		await fillTextWords({ budgetMs: 60_000 });
		expect(await sizes()).toEqual([
			[5, 5],
			[20, 20]
		]);
	});

	it('starts no batch past its budget and goes on in the next pass', async () => {
		await withoutTextWords();
		expect(await fillTextWords({ budgetMs: -1 })).toEqual({ filled: 0, done: false });
		expect(await fillTextWords({ budgetMs: 0, batch: 2 })).toMatchObject({ done: false });
		expect(await fillTextWords({ batch: 2 })).toMatchObject({ done: true });
		for (const row of await stored()) expect(row.words).toBe(row.expected);
	});

	it('waits for no write, and takes the note in a later pass', async () => {
		await withoutTextWords();
		const held = and(eq(note.ownerId, userId), eq(note.path, 'b.md'));
		await db.transaction(async (tx) => {
			await tx.select({ id: note.id }).from(note).where(held).for('update');
			expect(await fillTextWords({ batch: 2 })).toEqual({ filled: 4, done: false });
		});
		expect(await runs()).toBe(0);
		expect(await fillTextWords({ batch: 2 })).toEqual({ filled: 1, done: true });
	});

	it('goes on past a batch whose notes are all locked', async () => {
		await withoutTextWords();
		const [first] = await db
			.select({ id: note.id })
			.from(note)
			.where(eq(note.ownerId, userId))
			.orderBy(note.id)
			.limit(1);
		await db.transaction(async (tx) => {
			await tx.select({ id: note.id }).from(note).where(eq(note.id, first.id)).for('update');
			expect(await fillTextWords({ batch: 1 })).toEqual({ filled: 4, done: false });
		});
		expect(await fillTextWords({ batch: 1 })).toEqual({ filled: 1, done: true });
	});

	it('runs in two processes at a time with the same result', async () => {
		await withoutTextWords();
		const passes = await Promise.all([fillTextWords({ batch: 1 }), fillTextWords({ batch: 1 })]);
		expect(passes[0].filled + passes[1].filled).toBe(5);
		if (!passes.some((pass) => pass.done)) await fillTextWords();
		for (const row of await stored()) expect(row.words).toBe(row.expected);
	});
});
