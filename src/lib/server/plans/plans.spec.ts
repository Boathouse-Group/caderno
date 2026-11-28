import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { note, noteVersion, user } from '#lib/server/db/schema.ts';
import { createApiToken } from '#lib/server/connections.ts';
import { listTrash, listVersions, restoreFromTrash } from '#lib/server/notes/history.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { createShare } from '#lib/server/sharing/sharing.ts';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { setPlansConfigForTests, type PlansConfig } from './config';
import {
	countNotes,
	getPlan,
	LimitError,
	noteUsageLine,
	recordAcceptedInvite,
	returnToDefaultPlan,
	simulateCheckout
} from './plans';

const config: PlansConfig = {
	defaultPlan: 'free',
	plans: {
		free: {
			notes: 3,
			notesPerAcceptedInvite: 1,
			notesMax: 4,
			assistants: 2,
			historyDays: 10,
			sharedFolders: 3,
			warnAtNotes: [2],
			checkout: false
		},
		personal: {
			notes: null,
			notesPerAcceptedInvite: 0,
			notesMax: null,
			assistants: null,
			historyDays: null,
			sharedFolders: null,
			warnAtNotes: [],
			checkout: true
		}
	}
};

let userId: string;

beforeEach(async () => {
	setPlansConfigForTests(config);
	userId = await createUser();
});
afterEach(() => setPlansConfigForTests(undefined));

async function emailOf(id: string): Promise<string> {
	return (await db.select({ e: user.email }).from(user).where(eq(user.id, id)))[0].e;
}

describe('note limit', () => {
	it('stops creating at the limit but never stops editing, and frees space on delete', async () => {
		const site = siteScope(userId);
		for (const n of [1, 2, 3]) await service.writeNote(site, `n${n}.md`, 'x');
		await expect(service.writeNote(site, 'n4.md', 'x')).rejects.toBeInstanceOf(LimitError);
		await service.editNote(site, 'n1.md', { operation: 'append', content: ' more' });
		await service.writeNote(site, 'n2.md', 'replaced');

		await service.deleteNote(site, 'n3.md');
		await service.writeNote(site, 'n4.md', 'x');
		const [trashed] = await listTrash(userId);
		await expect(restoreFromTrash(userId, trashed.id)).rejects.toBeInstanceOf(LimitError);
	});

	it('leaves starter-vault notes out of the count', async () => {
		const site = siteScope(userId);
		await service.writeNote(site, 'a.md', 'x');
		await db.update(note).set({ isTemplate: true }).where(eq(note.ownerId, userId));
		expect(await countNotes(userId)).toBe(0);
	});

	it('counts notes a recipient writes in a shared folder for the owner', async () => {
		await service.writeNote(siteScope(userId), 'Shared/a.md', 'x');
		const friend = await createUser();
		const [folderId] = await service.folderIdsByPath(userId, ['Shared']);
		await shareAccepted({
			ownerId: userId,
			folderId,
			email: await emailOf(friend),
			access: 'write'
		});
		await ws.writeNote(siteScope(friend), '@Shared/b.md', 'x');
		await ws.writeNote(siteScope(friend), '@Shared/c.md', 'x');
		await expect(ws.writeNote(siteScope(friend), '@Shared/d.md', 'x')).rejects.toBeInstanceOf(
			LimitError
		);
		expect(await countNotes(friend)).toBe(0);
	});

	it('warns assistants in one line from the threshold on', async () => {
		const site = siteScope(userId);
		await service.writeNote(site, 'a.md', 'x');
		expect(await noteUsageLine(userId)).toBeNull();
		await service.writeNote(site, 'b.md', 'x');
		expect(await noteUsageLine(userId)).toBe('Notebook usage: 2 of 3 notes.');
	});

	it('grows with accepted invitations, once per new account, up to the ceiling', async () => {
		const a = await createUser();
		const b = await createUser();
		expect(await recordAcceptedInvite(userId, a)).toBe(true);
		expect(await recordAcceptedInvite(userId, a)).toBe(false);
		expect(await recordAcceptedInvite(userId, userId)).toBe(false);
		await recordAcceptedInvite(userId, b);
		expect((await getPlan(userId))?.noteLimit).toBe(4);
	});
});

describe('other limits', () => {
	it('limits connected assistants', async () => {
		await createApiToken({ userId, name: 'one', access: 'read', folderIds: 'all' });
		await createApiToken({ userId, name: 'two', access: 'read', folderIds: 'all' });
		await expect(
			createApiToken({ userId, name: 'three', access: 'read', folderIds: 'all' })
		).rejects.toBeInstanceOf(LimitError);
	});

	it('limits shared folders, not the people a folder is shared with', async () => {
		const site = siteScope(userId);
		for (const f of ['A', 'B', 'C', 'D']) await service.createFolder(site, f);
		const [a, b, c, d] = await service.folderIdsByPath(userId, ['A', 'B', 'C', 'D']);
		await createShare({ ownerId: userId, folderId: a, email: 'p1@example.test', access: 'read' });
		await createShare({ ownerId: userId, folderId: a, email: 'p2@example.test', access: 'read' });
		await createShare({ ownerId: userId, folderId: b, email: 'p1@example.test', access: 'read' });
		await createShare({ ownerId: userId, folderId: c, email: 'p1@example.test', access: 'read' });
		await expect(
			createShare({ ownerId: userId, folderId: d, email: 'p1@example.test', access: 'read' })
		).rejects.toBeInstanceOf(LimitError);
	});

	it('shows only the history window of the plan', async () => {
		const site = siteScope(userId);
		await service.writeNote(site, 'h.md', 'one');
		await service.writeNote(site, 'h.md', 'two');
		await db
			.update(noteVersion)
			.set({ createdAt: new Date(Date.now() - 30 * 24 * 3600 * 1000) })
			.where(eq(noteVersion.version, 1));
		expect((await listVersions(userId, 'h.md')).map((v) => v.version)).toEqual([2]);
	});
});

describe('changing plan', () => {
	it('lifts limits after the simulated checkout and keeps everything when going back', async () => {
		const site = siteScope(userId);
		for (const n of [1, 2, 3]) await service.writeNote(site, `n${n}.md`, 'x');
		await simulateCheckout(userId, { plan: 'personal', name: 'Ana', country: 'PT' });
		await service.writeNote(site, 'n4.md', 'x');
		await returnToDefaultPlan(userId);
		expect(await countNotes(userId)).toBe(4);
		expect((await service.readNote(site, 'n4.md')).content).toBe('x');
		await expect(service.writeNote(site, 'n5.md', 'x')).rejects.toBeInstanceOf(LimitError);
	});

	it('has no limits without plans (self-hosted)', async () => {
		setPlansConfigForTests(null);
		const site = siteScope(userId);
		for (const n of [1, 2, 3, 4, 5]) await service.writeNote(site, `n${n}.md`, 'x');
		expect(await getPlan(userId)).toBeNull();
	});
});
