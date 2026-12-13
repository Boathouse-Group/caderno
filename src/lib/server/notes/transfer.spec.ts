import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { userSuspension } from '#lib/server/db/schema.ts';
import { MAX_NOTE_BYTES } from '#lib/notes/limits.ts';
import { NoteError, siteScope } from './scope';
import * as notes from './service';
import { exportNotebook, ImportError, importZip, IMPORT_LIMITS } from './transfer';

let userId: string;

beforeEach(async () => {
	userId = await createUser();
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('export and import', () => {
	it('exports every live note, private ones included, and imports them into another notebook', async () => {
		const site = siteScope(userId);
		await notes.writeNote(site, 'Projetos/Plano.md', '# Plano');
		await notes.writeNote(site, 'Diário/hoje.md', 'secreto');
		await notes.writeNote(site, 'apagada.md', 'x');
		await notes.deleteNote(site, 'apagada.md');
		await notes.setFolderFlags(userId, 'Diário', { isPrivate: true });

		const zip = await exportNotebook(userId, 'notebook-x');
		const files = unzipSync(zip);
		expect(Object.keys(files).sort()).toEqual([
			'notebook-x/Diário/hoje.md',
			'notebook-x/Projetos/Plano.md'
		]);

		const other = await createUser();
		const result = await importZip(other, zip, { overwrite: false });
		expect(result).toEqual({ created: 2, updated: 0, skipped: 0, ignored: [], tooLarge: [] });
		expect((await notes.readNote(siteScope(other), 'Projetos/Plano.md')).content).toBe('# Plano');
	});

	it('skips or replaces existing notes, and leaves out other files', async () => {
		await notes.writeNote(siteScope(userId), 'a.md', 'old');
		const zip = zipSync({
			'a.md': strToU8('new'),
			'b.md': strToU8('b'),
			'image.png': new Uint8Array([1, 2, 3]),
			'bad|name.md': strToU8('x'),
			'.obsidian/app.json': strToU8('{}'),
			'__MACOSX/a.md': strToU8('junk')
		});
		expect(await importZip(userId, zip, { overwrite: false })).toEqual({
			created: 1,
			updated: 0,
			skipped: 1,
			ignored: ['bad|name.md', 'image.png'],
			tooLarge: []
		});
		expect((await notes.readNote(siteScope(userId), 'a.md')).content).toBe('old');
		const again = await importZip(userId, zip, { overwrite: true });
		expect(again).toMatchObject({ updated: 2 });
		expect((await notes.readNote(siteScope(userId), 'a.md')).content).toBe('new');
	});

	it('refuses files that are not zips and zips that unpack too large', async () => {
		await expect(
			importZip(userId, strToU8('not a zip'), { overwrite: false })
		).rejects.toBeInstanceOf(ImportError);
		const files: Record<string, Uint8Array> = {};
		const each = IMPORT_LIMITS.fileBytes;
		for (let i = 0; i * each <= IMPORT_LIMITS.totalBytes; i++) {
			files[`n${i}.md`] = new Uint8Array(each).fill(97);
		}
		await expect(importZip(userId, zipSync(files), { overwrite: false })).rejects.toMatchObject({
			code: 'too_large'
		});
		expect(strFromU8(strToU8('ok'))).toBe('ok');
	});

	it('leaves out a note above the note cap, names it, and imports the rest', async () => {
		expect(IMPORT_LIMITS.fileBytes).toBe(MAX_NOTE_BYTES);
		const zip = zipSync({
			'vault/big.md': new Uint8Array(MAX_NOTE_BYTES + 1).fill(97),
			'vault/small.md': strToU8('small'),
			'vault/big.png': new Uint8Array(MAX_NOTE_BYTES + 1)
		});
		expect(await importZip(userId, zip, { overwrite: false })).toEqual({
			created: 1,
			updated: 0,
			skipped: 0,
			ignored: ['big.png'],
			tooLarge: ['big.md']
		});
		expect((await notes.readNote(siteScope(userId), 'small.md')).content).toBe('small');
	});

	it('reports a note whose turn took too long as not imported, not as ignored, and imports the rest', async () => {
		const real = notes.writeNote;
		vi.spyOn(notes, 'writeNote').mockImplementation((scope, path, ...rest) =>
			path === 'busy.md'
				? Promise.reject(new NoteError('busy', 'The note is busy'))
				: real(scope, path, ...rest)
		);
		const zip = zipSync({ 'busy.md': strToU8('b'), 'other.md': strToU8('o') });
		expect(await importZip(userId, zip, { overwrite: false })).toEqual({
			created: 1,
			updated: 0,
			skipped: 0,
			ignored: [],
			tooLarge: [],
			busy: ['busy.md']
		});
		vi.restoreAllMocks();
		// Importing again brings it, and keeps the other note as it was.
		expect(await importZip(userId, zip, { overwrite: false })).toMatchObject({
			created: 1,
			skipped: 1
		});
		expect((await notes.readNote(siteScope(userId), 'busy.md')).content).toBe('b');
	});

	it('stops when the account is suspended, and keeps the notes before that', async () => {
		const real = notes.writeNote;
		const write = vi.spyOn(notes, 'writeNote').mockImplementation(async (...args) => {
			const written = await real(...args);
			if (args[1] === 'a.md') await db.insert(userSuspension).values({ userId });
			return written;
		});
		const zip = zipSync({ 'a.md': strToU8('a'), 'b.md': strToU8('b'), 'c.md': strToU8('c') });
		await expect(importZip(userId, zip, { overwrite: false })).rejects.toMatchObject({
			reason: 'suspended'
		});
		// The first file it refuses is the last one it tries.
		expect(write.mock.calls.map((call) => call[1])).toEqual(['a.md', 'b.md']);
		vi.restoreAllMocks();
		const left = await notes.listNotes(siteScope(userId));
		expect(left.map((n) => n.path)).toEqual(['a.md']);
	});
});
