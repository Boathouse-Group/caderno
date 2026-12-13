import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { shareAccepted } from '../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { folder, note } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { folderIdsByPath, writeNote } from '#lib/server/notes/service.ts';
import { load } from './+layout.server';

/* The sidebar's tree gets every note path of the notebook, with no cap. */

type Data = { notes: { path: string }[] };

let me: string;

function event(cookies: Record<string, string> = {}) {
	return {
		locals: { user: { id: me } },
		cookies: { get: (name: string) => cookies[name] },
		depends: () => {}
	} as never;
}

async function notePaths(): Promise<string[]> {
	return ((await load(event())) as Data).notes.map((n) => n.path);
}

/** Inserts the rows directly: the writes of the service would take long for this many. */
async function insertNotes(ownerId: string, paths: string[], deletedAt: Date | null = null) {
	for (let i = 0; i < paths.length; i += 1000) {
		await db
			.insert(note)
			.values(paths.slice(i, i + 1000).map((path) => ({ ownerId, path, content: 'x', deletedAt })));
	}
}

function numbered(folderPath: string, count: number): string[] {
	return Array.from({ length: count }, (_, i) => `${folderPath}/n${String(i).padStart(4, '0')}.md`);
}

beforeEach(async () => {
	me = await createUser('Ana');
});

describe('the sidebar the layout draws in the first HTML', () => {
	it('has the width the browser keeps, and none for a value that is no width', async () => {
		const width = async (cookies?: Record<string, string>) =>
			((await load(event(cookies))) as { sidebarWidth: number | null }).sidebarWidth;
		expect(await width({ 'notes-sidebar-width': '320' })).toBe(320);
		expect(await width()).toBeNull();
		expect(await width({ 'notes-sidebar-width': '4000' })).toBeNull();
		expect(await width({ 'notes-sidebar-width': '300;color:red' })).toBeNull();
	});
});

describe('the notes the layout gives the sidebar', () => {
	it('hold every note of a notebook with more than 500, the last by path included', async () => {
		await insertNotes(me, [
			...numbered('Arquivo', 700),
			'Projetos/Obras/Plano.md',
			'Projetos/Zeta.md'
		]);

		const paths = await notePaths();
		expect(paths).toHaveLength(702);
		expect(paths).toContain('Projetos/Zeta.md');
		expect(paths).toContain('Projetos/Obras/Plano.md');
	});

	it('hold only the path', async () => {
		await writeNote(siteScope(me), 'Plano.md', 'o plano');
		const [first] = ((await load(event())) as Data).notes;
		expect(Object.keys(first)).toEqual(['path']);
	});

	it('leave out deleted notes', async () => {
		await insertNotes(me, ['Vivo.md']);
		await insertNotes(me, ['Apagado.md'], new Date());
		expect(await notePaths()).toEqual(['Vivo.md']);
	});

	it('hold the notes of an accepted share, without its private folders, past 500 own notes', async () => {
		const owner = await createUser('Dono');
		await insertNotes(owner, [
			'Projetos/Plano.md',
			'Projetos/Privado/Segredo.md',
			'Projetos/Zeta.md',
			...numbered('Projetos/Obras', 10)
		]);
		await db.insert(folder).values([
			{ ownerId: owner, path: 'Projetos' },
			{ ownerId: owner, path: 'Projetos/Privado', isPrivate: true }
		]);
		const folderId = (await folderIdsByPath(owner, ['Projetos']))[0];
		const { share } = await shareAccepted({
			ownerId: owner,
			folderId,
			email: `${me}@example.test`,
			access: 'read'
		});
		await insertNotes(me, numbered('Arquivo', 600));

		const paths = await notePaths();
		const mount = `@${share.mountName}`;
		expect(paths).toHaveLength(600 + 12);
		expect(paths).toContain(`${mount}/Zeta.md`);
		expect(paths).toContain(`${mount}/Plano.md`);
		expect(paths).toContain(`${mount}/Obras/n0009.md`);
		expect(paths.some((p) => p.includes('Segredo'))).toBe(false);
	});
});
