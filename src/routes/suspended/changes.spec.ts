import { zipSync, strToU8 } from 'fflate';
import { and, eq, isNull } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { hold, start, until, waiting } from '../../../tests/helpers/locks';
import { folderSharedWith } from '../../../tests/helpers/sharing';
import { createUser } from '../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, note, noteVersion, share, userSuspension } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { baseCopyContent, baseCopyPath } from '#lib/server/skills/skills.ts';
import { createTeam, teamFor } from '#lib/server/teams/teams.ts';
import { actions as folderPage } from '../(notebook)/folder/[...path]/+page.server';
import { actions as notesPage } from '../(notebook)/notes/+page.server';
import { actions as notePage } from '../(notebook)/notes/[...path]/+page.server';
import { actions as skillPage } from '../(notebook)/skills/[name]/edit/+page.server';
import { actions as trashPage } from '../(notebook)/trash/+page.server';
import { actions as historyPage } from '../history/[...path]/+page.server';
import { actions as dataPage } from '../settings/data/+page.server';
import { actions as teamPage } from '../settings/team/+page.server';
import { actions as teamHistoryPage } from '../settings/team/history/[...path]/+page.server';

/*
 * The account is suspended after the request hook let the change in. The tests call the actions
 * without the hook, so each of them meets that.
 */

type Action = (event: never) => unknown;

/** Posts a form to an action of a page, as the signed-in person. */
function post(
	action: Action,
	userId: string,
	fields: Record<string, string | File> = {},
	params: Record<string, string> = {}
): Promise<unknown> {
	const url = new URL('http://localhost/page');
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	const event = {
		request: new Request(url, { method: 'POST', body }),
		params,
		url,
		locals: { user: { id: userId, name: 'Ana', email: 'ana@example.test' } }
	};
	return Promise.resolve(action(event as never));
}

const suspend = (userId: string) => db.insert(userSuspension).values({ userId });

/** What the hook answers every request of a suspended person, which the page's scripts follow. */
const NOTICE = { status: 303, location: '/suspended' };

/** Ana's notebook, her team, and what the forms name by id. */
async function notebook() {
	const ana = await createUser('Ana');
	const site = siteScope(ana);
	await folderSharedWith(ana, 'Horta');
	await createTeam({ creatorId: ana, name: `Equipa ${ana.slice(0, 5)}`, trial: true });
	const space = `@${(await teamFor(ana))!.mount}`;
	for (const path of ['Obra/Plano.md', 'Obra/Velha.md', `${space}/Plano.md`, `${space}/Velha.md`]) {
		await ws.writeNote(site, path, 'antes');
		await ws.writeNote(site, path, 'depois');
	}
	const binned: string[] = [];
	for (const path of ['Obra/Velha.md', `${space}/Velha.md`]) {
		const { id } = await ws.readNote(site, path);
		await ws.deleteNote(site, path);
		binned.push(id);
	}
	await ws.writeNote(site, 'Obra/Nome.md', 'x');
	await ws.moveNote(site, 'Obra/Nome.md', 'Obra/Nome novo.md');
	await ws.writeNote(site, 'Obra/Liga.md', '[[Nome]]');
	const copy = baseCopyPath('note-conventions');
	await ws.writeNote(site, copy, baseCopyContent('note-conventions')!);
	const [obra] = await db
		.select({ id: folder.id })
		.from(folder)
		.where(and(eq(folder.ownerId, ana), eq(folder.path, 'Obra')));
	return {
		ana,
		site,
		copy,
		obra: obra.id,
		plano: (await ws.readNote(site, 'Obra/Plano.md')).id,
		horta: (await ws.listFolders(site)).find((f) => f.path === '@Horta')!.id,
		binned: binned[0],
		teamBinned: binned[1]
	};
}
type Notebook = Awaited<ReturnType<typeof notebook>>;

const note1 = { path: 'Obra/Plano.md' };
const archive = () =>
	new File([zipSync({ 'a.md': strToU8('a'), 'b.md': strToU8('b') }).slice()], 'notas.zip');

const forms: [string, (n: Notebook) => Promise<unknown>][] = [
	[
		'a note save',
		(n) => post(notePage.save, n.ana, { content: 'novo texto', version: '2' }, note1)
	],
	['a note mark', (n) => post(notePage.protect, n.ana, { value: 'true' }, note1)],
	[
		'a note move',
		(n) => post(notePage.move, n.ana, { name: 'Outro', folder: 'Obra', noteId: n.plano }, note1)
	],
	['the links fix', (n) => post(notePage.fixLinks, n.ana, {}, { path: 'Obra/Liga.md' })],
	[
		'a return to the default skill',
		(n) => post(notePage.resetDefault, n.ana, {}, { path: n.copy })
	],
	['a note delete', (n) => post(notePage.delete, n.ana, { noteId: n.plano }, note1)],
	[
		'a new note',
		(n) => post(notesPage.createNote, n.ana, { name: 'Nova', folder: 'Obra', folderId: n.obra })
	],
	[
		'a new folder',
		(n) => post(notesPage.createFolder, n.ana, { name: 'Nova', folder: 'Obra', folderId: n.obra })
	],
	['a template', (n) => post(notesPage.template, n.ana, { template: 'llm-wiki' })],
	[
		'a skill in a folder',
		(n) =>
			post(
				folderPage.createSkill,
				n.ana,
				{ title: 'Atas', description: 'Como escrever atas' },
				{ path: 'Obra/Skills' }
			)
	],
	[
		'a folder mark',
		(n) =>
			post(
				folderPage.flag,
				n.ana,
				{ folderId: n.obra, flag: 'private', value: 'true' },
				{ path: 'Obra' }
			)
	],
	[
		'a new share',
		(n) =>
			post(folderPage.share, n.ana, { folderId: n.obra, email: 'rui@example.test', access: 'read' })
	],
	[
		'a folder rename',
		(n) =>
			post(
				folderPage.rename,
				n.ana,
				{ name: 'Casa', parent: '', folderId: n.obra },
				{ path: 'Obra' }
			)
	],
	[
		'a new place for a shared folder',
		(n) => post(folderPage.rename, n.ana, { parent: 'Obra', folderId: n.horta }, { path: '@Horta' })
	],
	[
		'a folder delete',
		(n) => post(folderPage.delete, n.ana, { folderId: n.obra }, { path: 'Obra' })
	],
	[
		'the copy of a built-in skill',
		(n) => post(skillPage.save, n.ana, { content: 'O meu texto' }, { name: 'using-the-notebook' })
	],
	['a restored version', (n) => post(historyPage.restore, n.ana, { version: '1' }, note1)],
	['a restored note', (n) => post(trashPage.restore, n.ana, { id: n.binned })],
	['a note deleted for good', (n) => post(trashPage.purge, n.ana, { id: n.binned })],
	['a restored note of the team', (n) => post(teamPage.restoreNote, n.ana, { id: n.teamBinned })],
	[
		'a restored version of the team',
		(n) => post(teamHistoryPage.restore, n.ana, { version: '1' }, { path: 'Plano.md' })
	],
	[
		'a skill of the team',
		(n) => post(teamPage.skill, n.ana, { title: 'Atas', description: 'Como escrever atas' })
	],
	['an import', (n) => post(dataPage.import, n.ana, { archive: archive() })]
];

/**
 * What a change could leave: the folders, the notes, how many versions, the shares, and the
 * place of the folder shared with the person.
 */
async function content(ownerId: string) {
	return {
		folders: await db.select().from(folder).where(eq(folder.ownerId, ownerId)).orderBy(folder.path),
		notes: await db
			.select({ path: note.path, version: note.version, deletedAt: note.deletedAt })
			.from(note)
			.where(eq(note.ownerId, ownerId))
			.orderBy(note.path, note.id),
		marks: await db.$count(note, and(eq(note.ownerId, ownerId), note.isProtected)),
		versions: await db.$count(noteVersion, eq(noteVersion.actorUserId, ownerId)),
		shares: await db.$count(share, eq(share.ownerId, ownerId)),
		places: await db
			.select({ parent: share.parentFolderId })
			.from(share)
			.where(eq(share.granteeId, ownerId))
	};
}

describe('a form whose change meets a suspended account', () => {
	it.each(forms)('%s leads to the notice and changes nothing', async (_, send) => {
		const n = await notebook();
		const before = await content(n.ana);
		await suspend(n.ana);
		await expect(send(n)).rejects.toMatchObject(NOTICE);
		expect(await content(n.ana)).toEqual(before);
	});

	it('leads to the notice when the suspension comes while the change waits', async () => {
		const n = await notebook();
		const release = await hold((tx) =>
			tx
				.select()
				.from(note)
				.where(and(eq(note.ownerId, n.ana), eq(note.path, note1.path), isNull(note.deletedAt)))
				.for('update')
		);
		const sent = start(post(notePage.save, n.ana, { content: 'novo', version: '2' }, note1));
		await until(async () => (await waiting()) === 1)
			.then(() => suspend(n.ana))
			.finally(release);
		expect(await sent.result).toMatchObject({ ok: false, error: NOTICE });
		expect((await ws.readNote(n.site, note1.path)).content).toBe('depois');
	});
});
