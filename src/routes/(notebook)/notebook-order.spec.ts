import { eq, like, sql } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { shareAccepted } from '../../../tests/helpers/sharing';
import { createUser } from '../../../tests/helpers/users';
import { folderName } from '#lib/notes/mount-path.ts';
import { buildTree } from '#lib/notes/tree.ts';
import { FOLDER_POSITIONS, type TreeOrder } from '#lib/notes/order.ts';
import { db } from '#lib/server/db/index.ts';
import { note, notebookPreference } from '#lib/server/db/schema.ts';
import { listTrash, restoreFromTrash } from '#lib/server/notes/history.ts';
import { setTreeOrder, treeOrder } from '#lib/server/notes/order.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { folderIdsByPath } from '#lib/server/notes/service.ts';
import { importZip } from '#lib/server/notes/transfer.ts';
import { deleteNote, editNote, moveNote, writeNote } from '#lib/server/notes/workspace.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { createTeam, teamFor } from '#lib/server/teams/teams.ts';
import { load } from './+layout.server';
import { actions } from './notes/+page.server';

/* The order of the sidebar: the saved choices, and the times the layout sends for it. */

interface Data extends TreeOrder {
	folders: { path: string; isPrivate: boolean }[];
	notes: { path: string; time?: number }[];
	builtInSkills: string[];
}

let me: string;

beforeEach(async () => {
	me = await createUser('Ana');
});

async function layout(): Promise<Data> {
	const event = {
		locals: { user: { id: me } },
		cookies: { get: () => undefined },
		depends: () => {}
	};
	return (await load(event as never)) as unknown as Data;
}

/** The choice as the sidebar's menu posts it. */
async function choose(body: Record<string, string>, userId = me) {
	const request = new Request('http://localhost/notes?/order', {
		method: 'POST',
		body: new URLSearchParams(body)
	});
	return (await actions.order({
		request,
		locals: { user: { id: userId } }
	} as never)) as { order?: string; status?: number; data?: { order: string } };
}

/** Sets when a note was created and last changed, by a name no other note has. */
const setTimes = (name: string, createdAt: Date, updatedAt: Date) =>
	db
		.update(note)
		.set({ createdAt, updatedAt })
		.where(like(note.path, `%${name}.md`));

/** The names at the top of the tree the sidebar draws from the layout's data. */
async function drawn(): Promise<string[]> {
	const data = await layout();
	return buildTree(data.folders, data.notes, data.builtInSkills, data).items.map(
		(item) => item.name
	);
}

describe('the saved order', () => {
	/** The two choices as the layout sends them. */
	const shown = async () => {
		const { order, folderPosition } = await layout();
		return { order, folderPosition };
	};
	const saved = { order: 'saved' };

	it('is by name with the folders first without a choice, and then what the person chose last', async () => {
		expect(await shown()).toEqual({ order: 'name', folderPosition: 'first' });
		expect(await choose({ order: 'changed' })).toEqual(saved);
		expect(await choose({ folderPosition: 'last' })).toEqual(saved);
		expect(await shown()).toEqual({ order: 'changed', folderPosition: 'last' });
		expect(await choose({ order: 'name', folderPosition: 'mixed' })).toEqual(saved);
		expect(await shown()).toEqual({ order: 'name', folderPosition: 'mixed' });
		expect(await choose({ order: 'created' })).toEqual(saved);
		expect(await shown()).toEqual({ order: 'created', folderPosition: 'mixed' });
		expect(
			await db.select().from(notebookPreference).where(eq(notebookPreference.userId, me))
		).toHaveLength(1);
	});

	it('changes only the choice the person made, and leaves the other as it is', async () => {
		await choose({ folderPosition: 'mixed' });
		expect(await treeOrder(me)).toEqual({ order: 'name', folderPosition: 'mixed' });
		await choose({ order: 'changed' });
		expect(await treeOrder(me)).toEqual({ order: 'changed', folderPosition: 'mixed' });
		await choose({ folderPosition: 'last' });
		expect(await treeOrder(me)).toEqual({ order: 'changed', folderPosition: 'last' });

		const other = await createUser('Rui');
		await choose({ order: 'changed' }, other);
		expect(await treeOrder(other)).toEqual({ order: 'changed', folderPosition: 'first' });
	});

	it("is each person's own", async () => {
		const other = await createUser('Rui');
		await choose({ order: 'changed', folderPosition: 'last' }, other);
		expect(await treeOrder(other)).toEqual({ order: 'changed', folderPosition: 'last' });
		expect(await treeOrder(me)).toEqual({ order: 'name', folderPosition: 'first' });
	});

	it('refuses a post without a choice or with one that does not exist, and keeps what there was', async () => {
		await choose({ order: 'changed', folderPosition: 'mixed' });
		for (const body of [
			{ order: 'size' },
			{ order: '' },
			{ folderPosition: 'middle' },
			{ folderPosition: '' },
			{ order: 'name', folderPosition: 'middle' },
			{ order: 'size', folderPosition: 'last' },
			{}
		]) {
			expect(await choose(body as Record<string, string>), JSON.stringify(body)).toMatchObject({
				status: 400,
				data: { order: 'invalid' }
			});
		}
		expect(await treeOrder(me)).toEqual({ order: 'changed', folderPosition: 'mixed' });
	});

	it('needs a signed-in person', async () => {
		const request = new Request('http://localhost/notes?/order', {
			method: 'POST',
			body: new URLSearchParams({ order: 'changed' })
		});
		await expect(actions.order({ request, locals: {} } as never)).rejects.toMatchObject({
			status: 401
		});
	});

	it('reads a value this release does not know as the default, and keeps the other choice', async () => {
		const row = { userId: me, noteOrder: 'from-a-newer-release', folderPosition: 'mixed' };
		await db.insert(notebookPreference).values(row);
		expect(await shown()).toEqual({ order: 'name', folderPosition: 'mixed' });
		await db
			.update(notebookPreference)
			.set({ noteOrder: 'changed', folderPosition: 'from-a-newer-release' })
			.where(eq(notebookPreference.userId, me));
		expect(await shown()).toEqual({ order: 'changed', folderPosition: 'first' });
	});

	it('has the folders first in a row written without their position', async () => {
		await db.execute(
			sql`insert into notebook_preference (user_id, note_order) values (${me}, 'changed')`
		);
		expect(await shown()).toEqual({ order: 'changed', folderPosition: 'first' });
	});
});

describe('the notes the layout sends', () => {
	const unlimited = {
		notes: null,
		notesPerAcceptedInvite: 0,
		notesMax: null,
		assistants: null,
		historyDays: null,
		sharedFolders: null,
		warnAtNotes: [],
		checkout: true
	};
	const config: PlansConfig = {
		defaultPlan: 'free',
		plans: { free: unlimited, personal: unlimited },
		teams: {
			memberPlan: 'personal',
			minSeats: 3,
			maxSeats: 8,
			trial: { days: 21, seats: 4 },
			checkout: true
		}
	};
	beforeEach(() => setPlansConfigForTests(config));
	afterEach(() => setPlansConfigForTests(undefined));

	it('have only the time of the order: own notes, shared ones and the team space', async () => {
		const tag = Math.random().toString(36).slice(2, 8);
		const owner = await createUser('Dono');
		await writeNote(siteScope(owner), `Projetos/Dias/Mala ${tag}.md`, 'x');
		const [folderId] = await folderIdsByPath(owner, ['Projetos']);
		const { share } = await shareAccepted({
			ownerId: owner,
			folderId,
			email: `${me}@example.test`,
			access: 'read'
		});
		await createTeam({ creatorId: me, name: `Equipa ${tag}`, trial: true });
		const team = `@${(await teamFor(me))!.mount}`;
		await writeNote(siteScope(me), `${team}/Ata ${tag}.md`, 'x');
		await writeNote(siteScope(me), `Casa/Obras ${tag}.md`, 'x');
		const day = (n: number) => new Date(`2026-12-0${n}T10:00:00Z`);
		await setTimes(`Obras ${tag}`, day(3), day(4));
		await setTimes(`Mala ${tag}`, day(1), day(6));
		await setTimes(`Ata ${tag}`, day(2), day(5));

		for (const folderPosition of FOLDER_POSITIONS) {
			await setTreeOrder(me, { folderPosition });
			const byName = await layout();
			expect(byName.notes).toHaveLength(3);
			for (const n of byName.notes) expect(Object.keys(n)).toEqual(['path']);
		}

		const mount = `@${share.mountName}`;
		for (const { order, times, folders } of [
			{ order: 'changed', times: [4, 6, 5], folders: [mount, team, 'Casa', 'Skills'] },
			{ order: 'created', times: [3, 1, 2], folders: ['Casa', team, mount, 'Skills'] }
		] as const) {
			await setTreeOrder(me, { order });
			const [own, shared, inTeam] = times.map((n) => day(n).getTime());
			const { notes } = await layout();
			expect(notes, order).toHaveLength(3);
			expect(notes, order).toEqual(
				expect.arrayContaining([
					{ path: `Casa/Obras ${tag}.md`, time: own },
					{ path: `${mount}/Dias/Mala ${tag}.md`, time: shared },
					{ path: `${team}/Ata ${tag}.md`, time: inTeam }
				])
			);
			// The tree the sidebar draws from it.
			expect(await drawn(), order).toEqual(folders.map(folderName));
		}
	});

	it('have the new time after a change', async () => {
		await setTreeOrder(me, { order: 'changed', folderPosition: 'mixed' });
		await writeNote(siteScope(me), 'Primeira.md', 'x');
		await writeNote(siteScope(me), 'Segunda.md', 'x');
		await db
			.update(note)
			.set({ updatedAt: new Date('2026-12-01T10:00:00Z') })
			.where(eq(note.ownerId, me));
		await writeNote(siteScope(me), 'Primeira.md', 'mudou');
		// The Skills folder has no notes here, so it has no time.
		expect(await drawn()).toEqual(['Primeira', 'Segunda', 'Skills']);
	});

	it('keep their creation date through every change, and a new note goes first', async () => {
		const site = siteScope(me);
		await setTreeOrder(me, { order: 'created', folderPosition: 'mixed' });
		for (const name of ['Antiga', 'Meio', 'Recente']) await writeNote(site, `${name}.md`, 'x');
		expect(await drawn()).toEqual(['Recente', 'Meio', 'Antiga', 'Skills']);

		await writeNote(site, 'Antiga.md', 'mudou');
		await editNote(site, 'Antiga.md', { operation: 'append', content: 'mais' });
		expect(await drawn()).toEqual(['Recente', 'Meio', 'Antiga', 'Skills']);

		await moveNote(site, 'Antiga.md', 'Casa/Velha.md');
		expect(await drawn()).toEqual(['Recente', 'Meio', 'Casa', 'Skills']);

		await deleteNote(site, 'Meio.md');
		const [binned] = await listTrash(me);
		await restoreFromTrash(me, binned.id);
		expect(await drawn()).toEqual(['Recente', 'Meio', 'Casa', 'Skills']);

		await writeNote(site, 'Nova.md', 'x');
		expect(await drawn()).toEqual(['Nova', 'Recente', 'Meio', 'Casa', 'Skills']);

		// An import creates a note now, and replaces the text of one that exists.
		const zip = zipSync({ 'Importada.md': strToU8('x'), 'Meio.md': strToU8('novo') });
		await importZip(me, zip, { overwrite: true });
		expect(await drawn()).toEqual(['Importada', 'Nova', 'Recente', 'Meio', 'Casa', 'Skills']);
	});
});
