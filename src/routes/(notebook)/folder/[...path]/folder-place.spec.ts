import { eq } from 'drizzle-orm';
import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection } from '../../../../../tests/helpers/notebook';
import { folderSharedWith, shareAccepted } from '../../../../../tests/helpers/sharing';
import { createUser } from '../../../../../tests/helpers/users';
import { moveWarningTexts } from '#lib/notes/folder-move.ts';
import { buildTree, type TreeFolder } from '#lib/notes/tree.ts';
import { getLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { connectionScope, createApiToken, revokeConnection } from '#lib/server/connections.ts';
import { db } from '#lib/server/db/index.ts';
import { connection, connectionFolder, note, share, user } from '#lib/server/db/schema.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { currentPath, revokeShare } from '#lib/server/sharing/sharing.ts';
import { createTeam, teamFor } from '#lib/server/teams/teams.ts';
import { load as layoutLoad } from '../../+layout.server';
import { actions as notesPage } from '../../notes/+page.server';
import { actions, load } from './+page.server';
import Page from './+page.svelte';
import type { LayoutData } from '../../$types';
import type { PageData } from './$types';

/*
 * Ana shares `Obra` with Rui. Rui gives it a place in the own notebook from its page, with the
 * dialog that renames or moves the other folders, and deletes folders that hold it.
 */

vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/folder'), form: null, status: 200, state: {} },
	navigating: { to: null },
	updated: { current: false }
}));

const locale = getLocale;
let rui: string;
let ana: string;
let site: Scope;

beforeEach(async () => {
	rui = await createUser('Rui');
	site = siteScope(rui);
	({ ownerId: ana } = await folderSharedWith(rui, 'Obra'));
	await ws.createFolder(site, 'Projetos/Casa');
	await ws.createFolder(site, 'Diário');
	await ws.createFolder(site, 'Fixa');
	await ws.createFolder(site, 'Skills/Textos');
	await ws.createFolder(site, 'Projetos/Skills');
	await service.setFolderFlags(rui, 'Diário', { isPrivate: true });
	await service.setFolderFlags(rui, 'Fixa', { isProtected: true });
});
afterEach(() => overwriteGetLocale(locale));

const event = (path: string, userId = rui, query = '') => ({
	params: { path },
	url: new URL(`http://localhost/folder/x${query}`),
	locals: { user: { id: userId, name: 'Rui', email: 'rui@example.test' } },
	cookies: { get: () => undefined },
	depends: () => undefined
});

const open = async (path: string, userId = rui, query = '') =>
	(await load(event(path, userId, query) as never)) as PageData;

type Answer = {
	status: number;
	location?: string;
	data?: {
		error?: { code: string };
		confirm?: string;
		move?: { name: string; parent: string };
	};
};

/** The id that the page of the folder at `path` posts now. */
const idAt = async (path: string) => {
	const now = await currentPath(site, path);
	return (await ws.listFolders(site)).find((f) => f.path === now)?.id ?? '';
};

/** Posts the form of a dialog, as a browser without scripts does too. */
const poster =
	(action: 'rename' | 'delete') =>
	async (path: string, fields: Record<string, string> = {}): Promise<Answer> => {
		const post = {
			...event(path),
			request: new Request(`http://localhost/folder/x?/${action}`, {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({ folderId: await idAt(path), ...fields })
			})
		};
		return Promise.resolve(actions[action](post as never)).catch(
			(e: Answer) => e
		) as Promise<Answer>;
	};
const move = poster('rename');
const remove = poster('delete');

/** The page's HTML with its data, in English. */
function html(data: PageData, form: unknown = null): string {
	overwriteGetLocale(() => 'en');
	return render(Page as never, { props: { data, form, params: {} } as never }).body;
}

const rootNow = async (scope = site) =>
	(await ws.listFolders(scope)).find((f) => f.shared && f.path === f.shared.root)?.path;

async function readOnly() {
	await db.update(share).set({ access: 'read' }).where(eq(share.granteeId, rui));
}

describe('the page of a folder shared with the person', () => {
	it('offers the top and the own folders that can take it, and only its place', async () => {
		const data = await open('@Obra');
		expect(data).toMatchObject({ canPlace: true, canChange: false, own: null, canShare: false });
		expect(data.moveParents).toEqual([
			'',
			...(await ws.listFolders(site))
				.filter((f) => !f.shared && !f.path.includes('Skills'))
				.map((f) => f.path)
		]);
		expect(data.moveParents).toEqual(
			expect.arrayContaining(['Projetos', 'Projetos/Casa', 'Diário', 'Fixa'])
		);
		const body = html(data);
		expect(body).toMatch(/data-testid="folder-rename"[^>]*>[\s\S]*?Move\s*<\/a>/);
		expect(body).not.toContain('Rename');
		expect(body).not.toContain('data-testid="folder-delete"');
	});

	it('offers a folder the person shares, and a share the person only reads can move', async () => {
		const [id] = await service.folderIdsByPath(rui, ['Projetos']);
		await shareAccepted({
			ownerId: rui,
			folderId: id,
			email: `${await createUser()}@example.test`,
			access: 'read'
		});
		await readOnly();
		const data = await open('@Obra');
		expect(data).toMatchObject({ canPlace: true, canCreate: false });
		expect(data.moveParents).toContain('Projetos');
		expect(await move('@Obra', { parent: 'Projetos' })).toMatchObject({
			status: 303,
			location: '/folder/Projetos/Obra?moved=0&links=0&place=1'
		});
	});

	it('has the form in the page without scripts, with no name in it', async () => {
		const body = html(await open('@Obra', rui, '?move'));
		const form = body.split('data-testid="move-in-page"')[1].split('</form>')[0];
		expect(form).toContain('Move this shared folder');
		expect(form).toContain('Only its place in your notebook changes.');
		expect(form).not.toContain('name="name"');
		expect(form).toContain('<select');
		expect(form).toMatch(/<option value=""[^>]*>Top of the notebook/);
	});

	it('gives no control to the team space', async () => {
		const name = `Equipa ${rui.slice(0, 5)}`;
		await createTeam({ creatorId: rui, name, trial: true });
		const team = `@${(await teamFor(rui))!.mount}`;
		const data = await open(team);
		expect(data).toMatchObject({
			canPlace: false,
			noPlace: null,
			canChange: false,
			moveParents: []
		});
		expect(html(data)).not.toContain('data-testid="folder-rename"');
		// A folder in the space, and one in the share, still move only inside it.
		await ws.createFolder(site, `${team}/Atas`);
		await ws.createFolder(site, '@Obra/Dentro');
		expect((await open(`${team}/Atas`)).moveParents).toEqual([team]);
		expect((await open('@Obra/Dentro')).moveParents).toEqual(['@Obra']);
		expect((await open('@Obra')).moveParents).not.toContain(team);
		expect(await move(team, { name, parent: 'Projetos' })).toMatchObject({
			status: 400,
			data: { error: { code: 'across' } }
		});
		expect((await ws.listFolders(site)).map((f) => f.path)).toContain(team);
	});

	/** What "Move" says without scripts, and the button that opens it. */
	const moveCard = async (path: string, userId = rui) => {
		const data = await open(path, userId, '?move');
		const body = html(data);
		expect(body).toMatch(/data-testid="folder-rename"[^>]*>[\s\S]*?Move\s*<\/a>/);
		const card = body
			.split('data-testid="move-in-page"')[1]
			.split('data-testid="folder-contents"')[0];
		return { data, card };
	};

	it('says that a share named "Skills" stays at the top, with no form', async () => {
		await folderSharedWith(rui, 'Skills');
		const { data, card } = await moveCard('@Skills');
		expect(data).toMatchObject({ canPlace: false, noPlace: 'named_skills', moveParents: [] });
		expect(card).toContain('so this shared folder cannot go into another folder.');
		expect(card).not.toContain('<form');
	});

	it('says to create a folder first when none can take the share, with no form', async () => {
		const bia = await createUser('Bia');
		await folderSharedWith(bia, 'Obra');
		// A folder for rules takes no share, so it does not count.
		await ws.createFolder(siteScope(bia), 'Skills/Textos');
		const { data, card } = await moveCard('@Obra', bia);
		expect(data).toMatchObject({ canPlace: false, noPlace: 'no_folder', moveParents: [] });
		expect(card).toContain('Create a folder of your own first, then choose "Move" again.');
		expect(card).not.toContain('<form');
		await ws.createFolder(siteScope(bia), 'Casa');
		expect(await open('@Obra', bia)).toMatchObject({ canPlace: true, noPlace: null });
	});
});

describe('the dialog of a folder shared with the person', () => {
	it('puts it in a folder and back at the top, and the links go on opening', async () => {
		const text = 'Ver [[@Obra/Plano]].';
		await ws.writeNote(site, 'Índice.md', text);
		expect(await move('@Obra', { parent: 'Projetos/Casa' })).toMatchObject({
			status: 303,
			location: '/folder/Projetos/Casa/Obra?moved=0&links=0&place=1'
		});
		expect((await ws.readNote(site, 'Índice.md')).content).toBe(text);
		await ws.writeNote(site, 'Índice.md', 'Ver [[Projetos/Casa/Obra/Plano]].');
		const data = await open('Projetos/Casa/Obra');
		expect(data).toMatchObject({ canPlace: true, path: 'Projetos/Casa/Obra' });
		expect(data.moveParents).toContain('Projetos/Casa');
		expect(await move('Projetos/Casa/Obra', { parent: '' })).toMatchObject({
			status: 303,
			location: '/folder/%40Obra?moved=0&links=1&place=1'
		});
		expect((await ws.readNote(site, 'Índice.md')).content).toBe(text);
		expect(await rootNow()).toBe('@Obra');
		// The owner's folder never moved.
		expect((await ws.listFolders(siteScope(ana))).map((f) => f.path)).toContain('Obra');
	});

	it('changes nothing for a form that has a name', async () => {
		expect(await move('@Obra', { name: 'Outro nome', parent: 'Projetos' })).toMatchObject({
			status: 404,
			data: { error: { code: 'not_found' } }
		});
		expect(await rootNow()).toBe('@Obra');
		expect((await ws.listFolders(siteScope(ana))).map((f) => f.path)).not.toContain('Outro nome');
	});

	it('leaves the share where it is for the form of an own folder that was there before', async () => {
		await ws.createFolder(site, 'Projetos/Obra');
		await ws.renameFolder(site, 'Projetos/Obra', 'Projetos/Outra');
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		expect(await move('Projetos/Obra', { name: 'Nova', parent: '', confirm: '' })).toMatchObject({
			status: 404,
			data: { error: { code: 'not_found' } }
		});
		expect(await rootNow()).toBe('Projetos/Obra');
	});

	it('works from a page that has the address of before', async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		expect(await move('@Obra', { parent: 'Projetos/Casa' })).toMatchObject({ status: 303 });
		expect(await rootNow()).toBe('Projetos/Casa/Obra');
	});

	it('says that the folder is gone to a page that is older than the last move', async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		await ws.placeSharedFolder(site, '@Obra', 'Fixa');
		const gone = {
			status: 404,
			data: { error: { code: 'not_found' }, move: { name: '', parent: 'Projetos/Casa' } }
		};
		expect(await move('Projetos/Obra', { parent: 'Projetos/Casa' })).toMatchObject(gone);
		// Also when a folder of the person's own is there now: the form asked to move the shared one.
		await ws.createFolder(site, 'Projetos/Obra');
		expect(await move('Projetos/Obra', { parent: 'Projetos/Casa' })).toMatchObject(gone);
		expect((await ws.listFolders(site)).map((f) => f.path)).toEqual(
			expect.arrayContaining(['Projetos/Obra', 'Fixa/Obra'])
		);
	});

	it('leaves a folder of the own with the name a share had before to the rename', async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		await ws.renameFolder(siteScope(ana), 'Obra', 'Reforma');
		expect(await rootNow()).toBe('Projetos/Reforma');
		await ws.createFolder(site, 'Projetos/Obra');
		expect(await move('Projetos/Obra', { name: 'Minha', parent: 'Projetos' })).toMatchObject({
			status: 303
		});
		expect((await ws.listFolders(site)).map((f) => f.path)).toEqual(
			expect.arrayContaining(['Projetos/Minha', 'Projetos/Reforma'])
		);
	});

	it.each([
		['a folder has the name', 'exists', () => ws.createFolder(site, 'Projetos/Obra'), 'Projetos'],
		[
			'a note has the name',
			'exists',
			() => ws.writeNote(site, 'Projetos/Obra.md', 'x'),
			'Projetos'
		],
		['it is there already', 'same', () => null, ''],
		['the place is a Skills folder', 'among_skills', () => null, 'Projetos/Skills'],
		['the place is not there', 'not_found', () => null, 'Nada'],
		[
			'the path gets too long',
			'too_long',
			() => ws.createFolder(site, 'x'.repeat(510)),
			'x'.repeat(510)
		],
		['the place is in a share', 'across', () => folderSharedWith(rui, 'Horta'), '@Horta']
	])('says why when %s', async (_, code, before, parent) => {
		await before();
		const answer = await move('@Obra', { parent });
		expect(answer.status).toBe(code === 'not_found' ? 404 : 400);
		expect(answer.data).toEqual({ error: { code }, move: { name: 'Obra', parent } });
		expect((await ws.listFolders(site)).map((f) => f.path)).toContain('@Obra');
	});

	it.each([
		['the shared folder', 'Diário/Obra', {}],
		['an own folder', 'Diário/Minha', { name: 'Minha' }]
	])('says that the chosen folder is gone before it asks about %s', async (_, path, name) => {
		await ws.createFolder(site, 'Vida');
		await ws.createFolder(site, 'Diário/Minha');
		await ws.placeSharedFolder(site, '@Obra', 'Diário');
		// The move out of the private folder has a warning, so a post without it asks.
		expect((await move(path, { ...name, parent: 'Vida' })).status).toBe(409);
		await ws.renameFolder(site, 'Vida', 'Vida nova');
		expect((await open(path)).moveConfirm['Vida']).toBeUndefined();
		for (const parent of ['Vida', '@Nada', '@Nada/Vida']) {
			expect(await move(path, { ...name, parent })).toMatchObject({
				status: 404,
				data: { error: { code: 'not_found' }, move: { parent } }
			});
		}
		// Another person's folder has the path of the chosen one now.
		await folderSharedWith(rui, 'Vida');
		await ws.createFolder(site, 'Projetos/Vida');
		await ws.renameFolder(site, 'Projetos/Vida', 'Projetos/Outra');
		await ws.placeSharedFolder(site, '@Vida', 'Projetos');
		for (const parent of ['Projetos/Vida', '@Vida']) {
			expect(await move(path, { ...name, parent })).toMatchObject({
				status: 400,
				data: { error: { code: 'across' } }
			});
		}
		expect((await ws.listFolders(site)).map((f) => f.path)).toContain(path);
		const parent = 'Vida nova';
		const confirm = (await open(path)).moveConfirm[parent];
		expect((await move(path, { ...name, parent, confirm })).status).toBe(303);
	});

	it('takes every form of a folder in a share for the move of another one there', async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos');
		const hers = siteScope(ana);
		for (const path of ['Obra/A', 'Obra/B']) await ws.createFolder(hers, path);
		// The page loaded before the owner gave the folder another name.
		await ws.renameFolder(hers, 'Obra', 'Reforma');
		for (const [root, parent] of [
			['Projetos/Obra', 'Projetos/Obra/B'],
			['Projetos/Reforma/B', 'Projetos/Reforma'],
			['@Reforma', '@Reforma/B'],
			['@Reforma/B', '@Reforma'],
			['@Obra', '@Obra/B']
		]) {
			expect(await move(`${root}/A`, { name: 'A', parent }), parent).toMatchObject({ status: 303 });
		}
		expect((await ws.listFolders(hers)).map((f) => f.path)).toContain('Reforma/B/A');
		expect(
			await move('Projetos/Reforma/B/A', { name: 'A', parent: 'Projetos/Reforma/Nada' })
		).toMatchObject({ status: 404, data: { error: { code: 'not_found' } } });
	});

	it('says why in the page for a browser without scripts', async () => {
		await ws.createFolder(site, 'Projetos/Obra');
		const { data: form } = await move('@Obra', { parent: 'Projetos' });
		const body = html(await open('@Obra'), form);
		const shown = body.split('data-testid="move-in-page"')[1];
		expect(shown).toContain(
			'That folder already has something with this name. Choose another folder.'
		);
		expect(shown).toMatch(/<option value="Projetos" selected/);
	});

	it('answers a place that is too long to be a path with a refusal', async () => {
		expect(await move('@Obra', { parent: 'x'.repeat(601) })).toMatchObject({
			status: 400,
			data: { error: { code: 'not_found' } }
		});
	});
});

describe('a new note or folder in the place of a share', () => {
	const create = async (action: 'createNote' | 'createFolder', folder: string, id?: string) =>
		Promise.resolve(
			notesPage[action]({
				...event(''),
				request: new Request(`http://localhost/notes?/${action}`, {
					method: 'POST',
					headers: { 'content-type': 'application/x-www-form-urlencoded' },
					body: new URLSearchParams({
						folder,
						folderId: id ?? (await idAt(folder)),
						name: 'Nova'
					})
				})
			} as never)
		).catch((e: Answer) => e) as Promise<Answer>;
	const own = async () => (await ws.listFolders(site)).filter((f) => !f.shared).map((f) => f.path);

	it('goes in the share while it is there, also by its path at the top', async () => {
		await move('@Obra', { parent: 'Projetos' });
		expect((await create('createNote', 'Projetos/Obra')).status).toBe(303);
		expect((await create('createFolder', '@Obra')).status).toBe(303);
		expect((await ws.readNote(siteScope(ana), 'Obra/Nova.md')).content).toBe('');
		expect((await ws.listFolders(siteScope(ana))).map((f) => f.path)).toContain('Obra/Nova');
	});

	it.each(['createNote', 'createFolder'] as const)(
		'makes nothing of the own for a page that is older than the end of the share (%s)',
		async (action) => {
			await move('@Obra', { parent: 'Projetos' });
			const id = await idAt('@Obra');
			const before = await own();
			const [made] = await db.select().from(share).where(eq(share.granteeId, rui));
			await revokeShare(ana, made.id);
			for (const folder of ['Projetos/Obra', '@Obra']) {
				expect(await create(action, folder, id), folder).toMatchObject({
					status: 404,
					data: { error: { code: 'not_found' } }
				});
			}
			expect(await own()).toEqual(before);
			expect(await ws.listNotes(site)).toEqual([]);
			expect((await create(action, 'Projetos')).status).toBe(303);
			expect((await create(action, '')).status).toBe(303);
		}
	);
});

describe('the warnings about what assistants see and do', () => {
	const said = async (parent: string) => {
		const root = (await rootNow())!;
		const all = (await open(root)).moveWarnings[parent];
		return Object.entries(all)
			.filter(([, value]) => (Array.isArray(value) ? value.length > 0 : value))
			.map(([name]) => name);
	};
	const place = (parent: string | null) =>
		rootNow().then((root) => ws.placeSharedFolder(site, root!, parent));

	it('come before a private or a protected folder, in and out', async () => {
		await ws.createFolder(site, 'Diário/Dentro');
		expect(await said('Projetos')).toEqual([]);
		expect(await said('')).toEqual([]);
		expect(await said('Diário')).toEqual(['entersPrivate']);
		expect(await said('Diário/Dentro')).toEqual(['entersPrivate']);
		expect(await said('Fixa')).toEqual(['entersProtected']);
		await place('Diário');
		expect(await said('Projetos')).toEqual(['leavesPrivate']);
		expect(await said('')).toEqual(['leavesPrivate']);
		expect(await said('Diário/Dentro')).toEqual([]);
		expect(await said('Fixa')).toEqual(['leavesPrivate', 'entersProtected']);
		await place('Fixa');
		expect(await said('Projetos')).toEqual(['leavesProtected']);
		expect(await said('Diário')).toEqual(['entersPrivate']);
	});

	it('say nothing of a protected folder when assistants could only read the share', async () => {
		await readOnly();
		expect(await said('Fixa')).toEqual([]);
		expect(await said('Diário')).toEqual(['entersPrivate']);
		await place('Fixa');
		expect(await said('')).toEqual([]);
		// The same when the owner protects the folder.
		await place(null);
		await db.update(share).set({ access: 'write' }).where(eq(share.granteeId, rui));
		await service.setFolderFlags(ana, 'Obra', { isProtected: true });
		expect(await said('Fixa')).toEqual([]);
	});

	it.each([
		[
			'Diário',
			'move-warning-hidden',
			'This folder goes into a private folder: your assistants will no longer see it.'
		],
		[
			'Fixa',
			'move-warning-read',
			'This folder goes into a protected folder: your assistants will only be able to read it.'
		]
	])('stop the move into %s until the person saves again', async (parent, testid, text) => {
		const first = await move('@Obra', { parent });
		expect(first.status).toBe(409);
		expect(await rootNow()).toBe('@Obra');
		const confirm = first.data!.confirm!;
		expect(confirm).toBe((await open('@Obra')).moveConfirm[parent]);
		const body = html(await open('@Obra'), first.data);
		expect(body.split(`data-testid="${testid}"`)[1]).toContain(text);
		// The confirmation of another place is not one for this.
		const other = (await open('@Obra')).moveConfirm[parent === 'Fixa' ? 'Diário' : 'Fixa'];
		expect(other).not.toBe('');
		expect((await move('@Obra', { parent, confirm: other })).status).toBe(409);
		expect((await move('@Obra', { parent, confirm })).status).toBe(303);
		expect(await rootNow()).toBe(`${parent}/Obra`);

		const back = await move(`${parent}/Obra`, { parent: '' });
		expect(back.status).toBe(409);
		expect(html(await open(`${parent}/Obra`), back.data)).toContain(
			parent === 'Diário'
				? 'This folder leaves a private folder: your assistants will see it.'
				: 'This folder leaves a protected folder: your assistants will be able to change it.'
		);
		await move(`${parent}/Obra`, { parent: '', confirm: back.data!.confirm! });
		expect(await rootNow()).toBe('@Obra');
	});
});

describe('the warnings about a connection limited to some folders', () => {
	const token = async (name: string, paths: string[], more: string[] = []) => {
		const folderIds = [...(await service.folderIdsByPath(rui, paths)), ...more];
		return (await createApiToken({ userId: rui, name, access: 'read', folderIds })).connection.id;
	};
	const sharedFolderId = async () =>
		(await db.select({ id: share.folderId }).from(share).where(eq(share.granteeId, rui)))[0].id;
	/** Who gains and who loses the share at a place, as its page says it. */
	const named = async (parent: string) => {
		const { seenBy, lostBy } = (await open((await rootNow())!)).moveWarnings[parent];
		return { seenBy, lostBy };
	};
	/** The connections that see the share now, through the scope each one has. */
	const seeing = async (ids: string[]) => {
		const scopes = await Promise.all(ids.map((id) => connectionScope(id)));
		return Promise.all(scopes.map(async (scope) => Boolean(await rootNow(scope!))));
	};

	it('name the ones that see it at the new place, and the ones that no longer do', async () => {
		await revokeConnection(rui, await token('Revogada', ['Projetos']));
		const ids = [
			await token('Casa só', ['Projetos/Casa']),
			await token('Projetos', ['Projetos', 'Projetos/Casa']),
			await token('Fixa', ['Fixa']),
			await token('A pasta', ['Fixa'], [await sharedFolderId()])
		];
		// One with all folders sees the share at every place.
		await createConnection(rui);

		const none = { seenBy: [], lostBy: [] };
		expect(await named('')).toEqual(none);
		expect(await named('Projetos')).toEqual({ seenBy: ['Projetos'], lostBy: [] });
		expect(await named('Projetos/Casa')).toEqual({ seenBy: ['Casa só', 'Projetos'], lostBy: [] });
		expect(await seeing(ids)).toEqual([false, false, false, true]);

		await ws.placeSharedFolder(site, '@Obra', 'Projetos/Casa');
		expect(await seeing(ids)).toEqual([true, true, false, true]);
		expect(await named('Projetos/Casa')).toEqual(none);
		expect(await named('Projetos')).toEqual({ seenBy: [], lostBy: ['Casa só'] });
		expect(await named('')).toEqual({ seenBy: [], lostBy: ['Casa só', 'Projetos'] });
		expect(await named('Fixa')).toEqual({ seenBy: ['Fixa'], lostBy: ['Casa só', 'Projetos'] });
		// The sentence about a private folder is true for all of them.
		expect(await named('Diário')).toEqual(none);
		await ws.placeSharedFolder(site, '@Obra', 'Diário');
		expect(await named('Projetos')).toEqual(none);
	});

	it('confirm a move and a delete with a short value, however many connections they name', async () => {
		const parent = (await service.folderIdsByPath(rui, ['Projetos']))[0];
		for (let i = 0; i < 25; i++) {
			const id = await createConnection(rui);
			await db
				.update(connection)
				.set({ name: `${i} ${'nome '.repeat(12)}`, allFolders: false })
				.where(eq(connection.id, id));
			await db.insert(connectionFolder).values({ connectionId: id, folderId: parent });
		}
		const hidden = (page: string, dialog: string) =>
			page.split(`data-testid="${dialog}"`)[1].match(/name="confirm" value="([^"]*)"/)?.[1];

		// Without scripts: the first post comes back with the warnings, and its form confirms them.
		const first = await move('@Obra', { parent: 'Projetos' });
		expect(first.status).toBe(409);
		const confirm = hidden(html(await open('@Obra'), first.data), 'move-in-page')!;
		expect(confirm).toHaveLength(43);
		expect(await move('@Obra', { parent: 'Projetos', confirm })).toMatchObject({ status: 303 });

		const shown = hidden(html(await open('Projetos', rui, '?delete')), 'delete-in-page')!;
		expect(shown).toHaveLength(43);
		expect((await remove('Projetos', { confirm: shown.slice(1) })).status).toBe(409);
		// A value of any length, as a page from before has, gets the warnings of now again.
		expect((await remove('Projetos', { confirm: 'x'.repeat(5000) })).status).toBe(409);
		expect(await remove('Projetos', { confirm: shown })).toMatchObject({ status: 303 });
	});

	it('stop the move until the person saves again, and the delete of the folder says it too', async () => {
		await token('Claude', ['Projetos']);
		await token('Agenda', ['Projetos']);
		const first = await move('@Obra', { parent: 'Projetos' });
		expect(first.status).toBe(409);
		expect(html(await open('@Obra'), first.data)).toContain(
			'This folder goes into a folder that the connections "Agenda" and "Claude" see: they will see it too.'
		);
		const confirm = first.data!.confirm!;
		// One more connection that would see it: the person read another warning.
		const later = await token('Mais uma', ['Projetos']);
		expect((await move('@Obra', { parent: 'Projetos', confirm })).status).toBe(409);
		await revokeConnection(rui, later);
		expect((await move('@Obra', { parent: 'Projetos', confirm })).status).toBe(303);

		const [held] = (await open('Projetos')).heldShares;
		expect(held).toMatchObject({ name: 'Obra', warnings: { lostBy: ['Agenda', 'Claude'] } });
		expect(moveWarningTexts(held.warnings).map((w) => w.text)).toEqual([
			'This folder leaves a folder that the connections "Agenda" and "Claude" see: they will no longer see it.'
		]);
	});
});

describe('where a placed share shows', () => {
	const tree = async () => {
		const { folders, notes } = (await layoutLoad(event('') as never)) as LayoutData;
		return buildTree(folders, notes);
	};
	const inside = (folder: TreeFolder, name: string): TreeFolder | undefined =>
		folder.items.find((item): item is TreeFolder => 'items' in item && item.name === name);

	it('is the place in the tree and the list of the folder, right after the move', async () => {
		expect(inside(await tree(), 'Obra')).toMatchObject({ path: '@Obra' });
		await move('@Obra', { parent: 'Projetos' });
		const now = await tree();
		expect(inside(now, 'Obra')).toBeUndefined();
		expect(inside(inside(now, 'Projetos')!, 'Obra')).toMatchObject({
			path: 'Projetos/Obra',
			shared: { kind: 'share', ownerName: 'Ana' }
		});
		expect((await open('Projetos')).subfolders).toContainEqual({
			path: 'Projetos/Obra',
			shared: { kind: 'share', ownerName: 'Ana', root: 'Projetos/Obra' }
		});
	});

	it('is among the other folders in the order of the names, at the top and in a folder', async () => {
		await folderSharedWith(rui, 'Horta');
		const top = () => tree().then((t) => t.items.map((item) => item.name));
		expect(await top()).toEqual(['Diário', 'Fixa', 'Horta', 'Obra', 'Projetos', 'Skills']);
		for (const name of ['Árvore', 'Zona']) await ws.createFolder(site, `Projetos/${name}`);
		await move('@Obra', { parent: 'Projetos' });
		await move('@Horta', { parent: 'Projetos' });
		expect(await top()).toEqual(['Diário', 'Fixa', 'Projetos', 'Skills']);
		const names = ['Árvore', 'Casa', 'Horta', 'Obra', 'Skills', 'Zona'];
		expect(inside(await tree(), 'Projetos')!.items.map((item) => item.name)).toEqual(names);
		expect((await open('Projetos')).subfolders.map((f) => f.path)).toEqual(
			names.map((name) => `Projetos/${name}`)
		);
	});
});

describe('the folder that holds placed shares', () => {
	beforeEach(async () => {
		await ws.placeSharedFolder(site, '@Obra', 'Projetos/Casa');
	});

	const held = async (path: string) => (await open(path)).heldShares.map((h) => h.name);
	/** What the page says about the shares in a folder, each with its name. */
	const saidIn = async (path: string) =>
		(await open(path)).heldShares.map(({ name, warnings }) => [
			name,
			...moveWarningTexts(warnings).map((w) => w.text)
		]);
	const deletes = async (path: string, confirm: string) =>
		expect(await remove(path, { confirm })).toMatchObject({ status: 303 });

	it.each([
		[
			'private',
			'Diário',
			'This folder leaves a private folder: your assistants will see it.',
			async (agent: Scope) => Boolean(await rootNow(agent))
		],
		[
			'protected',
			'Fixa',
			'This folder leaves a protected folder: your assistants will be able to change it.',
			(agent: Scope) =>
				ws.writeNote(agent, '@Obra/Plano.md', 'y').then(
					() => true,
					() => false
				)
		]
	])(
		'says what its assistants can do after the delete of a folder in a %s one',
		async (_, around, text, allowed) => {
			const agent: Scope = { ...site, agent: true };
			await ws.createFolder(site, `${around}/Velha/Dentro`);
			await ws.placeSharedFolder(site, '@Obra', `${around}/Velha/Dentro`);
			// Another share that the person only reads: a protected folder changes nothing for it.
			const { shareId } = await folderSharedWith(rui, 'Horta');
			await ws.placeSharedFolder(site, '@Horta', `${around}/Velha`);
			await db.update(share).set({ access: 'read' }).where(eq(share.id, shareId));
			expect(await allowed(agent)).toBe(false);
			expect(await saidIn(`${around}/Velha`)).toEqual([
				['Horta', ...(around === 'Diário' ? [text] : [])],
				['Obra', text]
			]);
			await deletes(`${around}/Velha`, (await open(`${around}/Velha`)).deleteConfirm);
			expect(await allowed(agent)).toBe(true);
		}
	);

	it('is not deleted before the person saw what assistants get of a share that came after the page', async () => {
		const agent: Scope = { ...site, agent: true };
		await ws.createFolder(site, 'Diário/Velha/Dentro');
		const seen = (await open('Diário/Velha')).deleteConfirm;
		expect(seen).toBe('');
		await ws.placeSharedFolder(site, '@Obra', 'Diário/Velha/Dentro');
		const first = await remove('Diário/Velha', { confirm: seen });
		expect(first.status).toBe(409);
		expect(await rootNow(agent)).toBeUndefined();

		// Without scripts the page has the form again, with the names and the warnings of now.
		const card = html(await open('Diário/Velha'), first.data).split(
			'data-testid="delete-in-page"'
		)[1];
		expect(card).toContain('The folder "Obra", shared with you, is kept');
		expect(card).toContain('This folder leaves a private folder: your assistants will see it.');
		const confirm = first.data!.confirm!;
		expect(confirm).toBe((await open('Diário/Velha')).deleteConfirm);

		// One more share is another warning, and so is the other one under the same warning.
		await folderSharedWith(rui, 'Horta');
		await ws.placeSharedFolder(site, '@Horta', 'Diário/Velha');
		const second = await remove('Diário/Velha', { confirm });
		expect(second.status).toBe(409);
		await ws.placeSharedFolder(site, 'Diário/Velha/Dentro/Obra', 'Projetos');
		expect((await remove('Diário/Velha', { confirm })).status).toBe(409);
		await ws.placeSharedFolder(site, 'Projetos/Obra', 'Diário/Velha/Dentro');
		await deletes('Diário/Velha', second.data!.confirm!);
		expect(await rootNow(agent)).toBeDefined();
	});

	it('asks nothing for a share whose warnings went away, or that had none', async () => {
		await ws.createFolder(site, 'Diário/Velha');
		await ws.placeSharedFolder(site, 'Projetos/Casa/Obra', 'Diário/Velha');
		const seen = (await open('Diário/Velha')).deleteConfirm;
		expect(seen).not.toBe('');
		await ws.placeSharedFolder(site, 'Diário/Velha/Obra', 'Projetos/Casa');
		await deletes('Diário/Velha', seen);
		// `Projetos/Casa` has a share that changes nothing for assistants.
		await deletes('Projetos/Casa', '');
		expect(await rootNow()).toBe('@Obra');
	});

	it('has the form in the page without scripts', async () => {
		const body = html(await open('Projetos/Casa', rui, '?delete'));
		expect(body).toMatch(/data-testid="folder-delete"[^>]* href="[^"]*\?delete"/);
		const card = body.split('data-testid="delete-in-page"')[1].split('</form>')[0];
		expect(card).toContain('Delete this folder?');
		expect(card).toContain('action="?/delete"');
		// Nothing to delete here: no form, whatever the address says.
		for (const path of ['Projetos/Casa/Obra', 'Projetos']) {
			const query = path === 'Projetos' ? '' : '?delete';
			expect(html(await open(path, rui, query))).not.toContain('delete-in-page');
		}
		// A refusal shows in it too.
		await service.setFolderFlags(rui, 'Projetos/Casa', { isProtected: true });
		const confirm = (await open('Projetos/Casa')).deleteConfirm;
		const refused = await remove('Projetos/Casa', { confirm });
		expect(refused.status).toBe(400);
		expect(
			html(await open('Projetos/Casa'), refused.data)
				.split('data-testid="delete-in-page"')[1]
				.split('</form>')[0]
		).toContain('role="alert"');
	});

	it('says nothing more when assistants see and do the same after it', async () => {
		const [{ warnings }] = (await open('Projetos')).heldShares;
		expect(moveWarningTexts(warnings)).toEqual([]);
	});

	it('lists its own notes however many newer ones the share has, and knows of the ones below', async () => {
		expect(await open('Projetos')).toMatchObject({ hasNotes: false, notes: [] });
		const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, n));
		await db.insert(note).values([
			{ ownerId: rui, path: 'Projetos/Minha.md', content: 'x', updatedAt: at(0) },
			...Array.from({ length: 500 }, (_, n) => ({
				ownerId: ana,
				path: `Obra/${n}.md`,
				content: 'x',
				updatedAt: at(n + 1)
			}))
		]);
		const data = await open('Projetos');
		expect(data.notes.map((n) => n.path)).toEqual(['Projetos/Minha.md']);
		expect(data.hasNotes).toBe(true);
		// A note only in a sub-folder: the delete sends it to the recycle bin as well.
		await ws.moveNote(site, 'Projetos/Minha.md', 'Projetos/Casa/Minha.md');
		expect(await open('Projetos')).toMatchObject({ hasNotes: true, notes: [] });
		// The notes of the share are no notes of the folder, and they are the ones of the share itself.
		await ws.deleteNote(site, 'Projetos/Casa/Minha.md');
		expect(await open('Projetos')).toMatchObject({ hasNotes: false, notes: [] });
		const inShare = await open('Projetos/Casa/Obra');
		expect(inShare.hasNotes).toBe(true);
		expect(inShare.notes).toHaveLength(500);
	});

	it('names them, at any depth, and a delete sends them back to the top', async () => {
		expect(await held('Projetos')).toEqual(['Obra']);
		expect(await held('Projetos/Casa')).toEqual(['Obra']);
		expect((await open('Diário')).heldShares).toEqual([]);
		// The shared folder itself has none, and neither has one whose name starts the same.
		expect((await open('Projetos/Casa/Obra')).heldShares).toEqual([]);
		await ws.createFolder(site, 'Proj');
		expect((await open('Proj')).heldShares).toEqual([]);
		await remove('Projetos/Casa');
		expect(await rootNow()).toBe('@Obra');
		expect((await ws.readNote(site, '@Obra/Plano.md')).content).toBe('x');
	});

	it('says nothing of them to the people the folder is shared with', async () => {
		const bia = await createUser('Bia');
		const [id] = await service.folderIdsByPath(rui, ['Projetos']);
		const [{ email }] = await db.select({ email: user.email }).from(user).where(eq(user.id, bia));
		await shareAccepted({ ownerId: rui, folderId: id, email, access: 'write' });
		for (const path of ['@Projetos', '@Projetos/Casa']) {
			const data = await open(path, bia);
			expect(data.heldShares, path).toEqual([]);
			expect(JSON.stringify(data), path).not.toMatch(/Obra|Ana/);
		}
	});

	it('does not name one that its owner keeps private', async () => {
		await service.setFolderFlags(ana, 'Obra', { isPrivate: true });
		expect((await open('Projetos/Casa')).heldShares).toEqual([]);
	});
});
