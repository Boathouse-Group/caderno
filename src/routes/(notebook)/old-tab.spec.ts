import { and, eq, isNull } from 'drizzle-orm';
import { render } from 'svelte/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { folderSharedWith } from '../../../tests/helpers/sharing';
import { createUser } from '../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, note, share } from '#lib/server/db/schema.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { load as layoutLoad } from './+layout.server';
import { actions as folderActions, load as loadFolder } from './folder/[...path]/+page.server';
import FolderPage from './folder/[...path]/+page.svelte';
import { actions as listActions } from './notes/+page.server';
import { actions as noteActions, load as loadNote } from './notes/[...path]/+page.server';

/*
 * Rui has a page of `Projetos/Obra` open, a folder of Rui's own. In another tab that folder gets
 * another name and the `Obra` that Ana shares goes to `Projetos`. The old page then has the path
 * of Ana's folder, and what it posts must change nothing there.
 */

vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/folder'), form: null, status: 200, state: {} },
	navigating: { to: null },
	updated: { current: false }
}));

let rui: string;
let ana: string;
let site: Scope;

beforeEach(async () => {
	rui = await createUser('Rui');
	site = siteScope(rui);
	({ ownerId: ana } = await folderSharedWith(rui, 'Obra'));
	await ws.writeNote(siteScope(ana), 'Obra/Fotos/Plano.md', 'da Ana');
	await ws.writeNote(site, 'Projetos/Obra/Plano.md', 'do Rui');
	await ws.writeNote(site, 'Projetos/Obra/Fotos/Plano.md', 'do Rui');
});

/** What the other tab does. */
async function swap() {
	await ws.renameFolder(site, 'Projetos/Obra', 'Projetos/Minha');
	await ws.placeSharedFolder(site, '@Obra', 'Projetos');
}

type Answer = { status: number; location?: string; data?: unknown };
const GONE = { status: 404, data: { error: { code: 'not_found' } } };

const event = (path: string, query = '') => ({
	params: { path },
	url: new URL(`http://localhost/x${query}`),
	locals: { user: { id: rui, name: 'Rui', email: 'rui@example.test' } },
	cookies: { get: () => undefined },
	depends: () => undefined
});

async function post(
	action: (event: never) => unknown,
	path: string,
	fields: Record<string, string>
): Promise<Answer> {
	const request = new Request('http://localhost/x', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(fields)
	});
	return Promise.resolve(action({ ...event(path), request } as never)).catch(
		(e: Answer) => e
	) as Promise<Answer>;
}

/** The fields that the form of `action` has in the page, as a browser without scripts posts them. */
async function fieldsOf(action: 'rename' | 'delete', path: string) {
	const query = action === 'rename' ? '?move' : '?delete';
	const data = await loadFolder(event(path, query) as never);
	const { body } = render(FolderPage as never, {
		props: { data, form: null, params: {} } as never
	});
	const form = body.split(`action="?/${action}"`)[1].split('</form>')[0];
	return Object.fromEntries(
		[...form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)].map(([tag]) => [
			/name="([^"]*)"/.exec(tag)![1],
			/value="([^"]*)"/.exec(tag)?.[1] ?? ''
		])
	);
}

/** Everything in Ana's notebook and the place of her share. */
async function stateOfAna() {
	return {
		notes: await db
			.select({ path: note.path, version: note.version, deletedAt: note.deletedAt })
			.from(note)
			.where(eq(note.ownerId, ana))
			.orderBy(note.path),
		folders: await db
			.select({ path: folder.path })
			.from(folder)
			.where(eq(folder.ownerId, ana))
			.orderBy(folder.path),
		place: await db.select({ in: share.parentFolderId }).from(share).where(eq(share.ownerId, ana))
	};
}

const noteId = async (path: string) =>
	((await loadNote(event(path) as never)) as { note: { id: string } }).note.id;

describe('a page that is older than the folder at its path', () => {
	it.each([
		['delete', {}],
		['move', { name: 'Outro', folder: 'Projetos/Obra' }]
	] as const)('does not %s a note there', async (action, fields) => {
		const path = 'Projetos/Obra/Plano.md';
		const id = await noteId(path);
		await swap();
		const before = await stateOfAna();
		expect(await post(noteActions[action], path, { ...fields, noteId: id })).toMatchObject(GONE);
		// A page without the field is older still.
		expect(await post(noteActions[action], path, fields)).toMatchObject(GONE);
		expect(await stateOfAna()).toEqual(before);
		// The page as it is after a reload can.
		const now = { ...fields, noteId: await noteId(path) };
		expect(await post(noteActions[action], path, now)).toMatchObject({ status: 303 });
	});

	it.each([
		['delete', {}],
		['rename', { name: 'Outro', parent: 'Projetos/Obra' }]
	] as const)('does not %s a folder there', async (action, fields) => {
		const path = 'Projetos/Obra/Fotos';
		const old = await fieldsOf(action, path);
		await swap();
		const before = await stateOfAna();
		expect(await post(folderActions[action], path, { ...old, ...fields })).toMatchObject(GONE);
		expect(await post(folderActions[action], path, fields)).toMatchObject(GONE);
		expect(await stateOfAna()).toEqual(before);
		const now = { ...(await fieldsOf(action, path)), ...fields };
		expect(await post(folderActions[action], path, now)).toMatchObject({ status: 303 });
	});

	it('does not give another shared folder a place', async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos/Obra');
		const path = 'Projetos/Obra/Obra';
		const old = await fieldsOf('rename', path);
		await ws.placeSharedFolder(site, path, null);
		const { ownerId } = await folderSharedWith(rui, 'Vila');
		await ws.renameFolder(siteScope(ana), 'Obra', 'Horta');
		await db
			.update(share)
			.set({ mountName: 'Obra', parentFolderId: await folderId('Projetos/Obra') })
			.where(eq(share.ownerId, ownerId));
		const answer = await post(folderActions.rename, path, { ...old, parent: '' });
		expect(answer).toMatchObject(GONE);
		const [row] = await db.select().from(share).where(eq(share.ownerId, ownerId));
		expect(row.parentFolderId).not.toBeNull();
	});

	it.each(['createNote', 'createFolder'] as const)('does not add to it (%s)', async (action) => {
		const choice = async (path: string) => {
			const { targets } = (await layoutLoad(event('') as never)) as {
				targets: { path: string; id: string }[];
			};
			return { name: 'Nova', folder: path, folderId: targets.find((t) => t.path === path)!.id };
		};
		for (const path of ['Projetos/Obra', 'Projetos/Obra/Fotos']) {
			const old = await choice(path);
			await swap();
			const before = await stateOfAna();
			expect(await post(listActions[action], '', old), path).toMatchObject(GONE);
			expect(await post(listActions[action], '', { name: 'Nova', folder: path })).toMatchObject(
				GONE
			);
			expect(await stateOfAna()).toEqual(before);
			expect(await post(listActions[action], '', await choice(path))).toMatchObject({
				status: 303
			});
			await ws.placeSharedFolder(site, '@Obra', null);
			await ws.renameFolder(site, 'Projetos/Minha', 'Projetos/Obra');
		}
		// The top of the notebook has no folder to name.
		expect(await post(listActions[action], '', { name: 'Solta', folder: '' })).toMatchObject({
			status: 303
		});
	});
});

describe('the id is checked where the change is made', () => {
	const other = '00000000-0000-4000-8000-000000000000';
	const path = 'Projetos/Obra/Fotos';

	it('in the own notebook and in a shared folder', async () => {
		for (const at of [path, '@Obra/Fotos']) {
			const changes = [
				ws.deleteNote(site, `${at}/Plano.md`, { expectedId: other }),
				ws.moveNote(site, `${at}/Plano.md`, `${at}/Outro.md`, { expectedId: other }),
				ws.deleteFolder(site, at, { expectedId: other }),
				ws.renameFolder(site, at, `${at} 2`, { expectedId: other }),
				ws.createFolder(site, `${at}/Nova`, { expectedParentId: other }),
				ws.writeNote(site, `${at}/Nova.md`, '', { expectedVersion: 0, expectedParentId: other })
			];
			for (const r of await Promise.allSettled(changes)) {
				expect(r).toMatchObject({ status: 'rejected', reason: { code: 'not_found' } });
			}
		}
		await expect(
			ws.placeSharedFolder(site, '@Obra', 'Projetos', { expectedId: other })
		).rejects.toMatchObject({ code: 'not_found' });
		const live = await db
			.select({ path: note.path })
			.from(note)
			.where(and(eq(note.ownerId, ana), isNull(note.deletedAt)));
		expect(live).toHaveLength(2);
	});
});

async function folderId(path: string): Promise<string> {
	const [row] = await db
		.select({ id: folder.id })
		.from(folder)
		.where(and(eq(folder.ownerId, rui), eq(folder.path, path)));
	return row.id;
}
