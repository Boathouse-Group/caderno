import { eq, like } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { shareAccepted } from '../../../tests/helpers/sharing';
import { createUser } from '../../../tests/helpers/users';
import { buildTree } from '#lib/notes/tree.ts';
import type { NoteOrder } from '#lib/notes/order.ts';
import { db } from '#lib/server/db/index.ts';
import { note, notebookPreference } from '#lib/server/db/schema.ts';
import { noteOrder, setNoteOrder } from '#lib/server/notes/order.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { folderIdsByPath } from '#lib/server/notes/service.ts';
import { writeNote } from '#lib/server/notes/workspace.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { createTeam, teamFor } from '#lib/server/teams/teams.ts';
import { load } from './+layout.server';
import { actions } from './notes/+page.server';

/* The order of the sidebar: the saved choice, and the times the layout sends for it. */

interface Data {
	order: NoteOrder;
	folders: { path: string; isPrivate: boolean }[];
	notes: { path: string; changed?: number }[];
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

/** Sets when a note last changed, by a name no other note has. */
const setChanged = (name: string, at: Date) =>
	db
		.update(note)
		.set({ updatedAt: at })
		.where(like(note.path, `%${name}.md`));

describe('the saved order', () => {
	it('is by name without a choice, and then what the person chose last', async () => {
		expect(await noteOrder(me)).toBe('name');
		expect((await layout()).order).toBe('name');
		expect(await choose({ order: 'changed' })).toEqual({ order: 'saved' });
		expect((await layout()).order).toBe('changed');
		expect(await choose({ order: 'name' })).toEqual({ order: 'saved' });
		expect((await layout()).order).toBe('name');
		expect(
			await db.select().from(notebookPreference).where(eq(notebookPreference.userId, me))
		).toHaveLength(1);
	});

	it("is each person's own", async () => {
		const other = await createUser('Rui');
		await choose({ order: 'changed' }, other);
		expect(await noteOrder(other)).toBe('changed');
		expect(await noteOrder(me)).toBe('name');
	});

	it('refuses anything that is not an order, and keeps the one there was', async () => {
		await choose({ order: 'changed' });
		for (const body of [{ order: 'size' }, { order: '' }, {}]) {
			expect(await choose(body as Record<string, string>)).toMatchObject({
				status: 400,
				data: { order: 'invalid' }
			});
		}
		expect(await noteOrder(me)).toBe('changed');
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

	it('reads a value this release does not know as by name', async () => {
		await db.insert(notebookPreference).values({ userId: me, noteOrder: 'from-a-newer-release' });
		expect((await layout()).order).toBe('name');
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

	it('have their time only by last change: own notes, shared ones and the team space', async () => {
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
		await setChanged(`Obras ${tag}`, new Date('2026-12-01T10:00:00Z'));
		await setChanged(`Mala ${tag}`, new Date('2026-12-03T10:00:00Z'));
		await setChanged(`Ata ${tag}`, new Date('2026-12-02T10:00:00Z'));

		const byName = await layout();
		expect(byName.notes).toHaveLength(3);
		for (const n of byName.notes) expect(Object.keys(n)).toEqual(['path']);

		await setNoteOrder(me, 'changed');
		const mount = `@${share.mountName}`;
		const data = await layout();
		expect(Object.fromEntries(data.notes.map((n) => [n.path, n.changed]))).toEqual({
			[`Casa/Obras ${tag}.md`]: Date.parse('2026-12-01T10:00:00Z'),
			[`${mount}/Dias/Mala ${tag}.md`]: Date.parse('2026-12-03T10:00:00Z'),
			[`${team}/Ata ${tag}.md`]: Date.parse('2026-12-02T10:00:00Z')
		});
		// The tree the sidebar draws from it.
		const tree = buildTree(data.folders, data.notes, data.builtInSkills, data.order);
		expect(tree.folders.map((f) => f.name)).toEqual([mount, team, 'Casa', 'Skills']);
	});

	it('have the new time after a change', async () => {
		await setNoteOrder(me, 'changed');
		await writeNote(siteScope(me), 'Primeira.md', 'x');
		await writeNote(siteScope(me), 'Segunda.md', 'x');
		await db
			.update(note)
			.set({ updatedAt: new Date('2026-12-01T10:00:00Z') })
			.where(eq(note.ownerId, me));
		await writeNote(siteScope(me), 'Primeira.md', 'mudou');
		const data = await layout();
		const tree = buildTree(data.folders, data.notes, data.builtInSkills, data.order);
		expect(tree.notes.map((n) => n.name)).toEqual(['Primeira', 'Segunda']);
	});
});
