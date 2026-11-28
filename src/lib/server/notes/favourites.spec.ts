import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { favourite, user } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { leaveShare, revokeShare } from '#lib/server/sharing/sharing.ts';
import {
	acceptInvitation,
	createTeam,
	inviteMember,
	leaveTeam,
	removeMember,
	teamFor
} from '#lib/server/teams/teams.ts';
import { isFavourite, listFavourites, setFavourite } from './favourites';
import { listTrash, purgeFromTrash, restoreFromTrash } from './history';
import { NoteError, siteScope } from './scope';
import * as service from './service';
import * as ws from './workspace';

let owner: string;
let friend: string;

async function emailOf(id: string): Promise<string> {
	return (await db.select({ e: user.email }).from(user).where(eq(user.id, id)))[0].e;
}

async function paths(userId: string): Promise<string[]> {
	return (await listFavourites(userId)).map((n) => n.path);
}

async function rows(userId: string): Promise<number> {
	return (await db.select().from(favourite).where(eq(favourite.userId, userId))).length;
}

/** Shares the owner's folder with the friend, who accepts it; returns the share id. */
async function shareWithFriend(path: string, access: 'read' | 'write' = 'write'): Promise<string> {
	const [folderId] = await service.folderIdsByPath(owner, [path]);
	const { share } = await shareAccepted({
		ownerId: owner,
		folderId,
		email: await emailOf(friend),
		access
	});
	return share.id;
}

beforeEach(async () => {
	owner = await createUser('Owner');
	friend = await createUser('Friend');
});

describe('marking favourites', () => {
	it('marks and unmarks own notes, sorted by name, and never twice', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Work/b.md', 'b');
		await service.writeNote(site, 'a.md', 'a');
		await setFavourite(owner, 'Work/b.md', true);
		await setFavourite(owner, 'a', true);
		await setFavourite(owner, 'a.md', true);
		expect(await paths(owner)).toEqual(['a.md', 'Work/b.md']);
		expect(await rows(owner)).toBe(2);
		expect(await isFavourite(owner, 'a.md')).toBe(true);

		await setFavourite(owner, 'a.md', false);
		expect(await paths(owner)).toEqual(['Work/b.md']);
		expect(await isFavourite(owner, 'a.md')).toBe(false);
		// Unmarking what is not a favourite changes nothing.
		await setFavourite(owner, 'a.md', false);
		expect(await paths(owner)).toEqual(['Work/b.md']);
	});

	it('refuses a note that does not exist or that the person cannot read', async () => {
		await service.writeNote(siteScope(owner), 'secret.md', 'x');
		// The same path in the friend's notebook is their own, and does not exist.
		await expect(setFavourite(friend, 'secret.md', true)).rejects.toBeInstanceOf(NoteError);
		await expect(setFavourite(friend, '@Nope/secret.md', true)).rejects.toBeInstanceOf(NoteError);
		expect(await isFavourite(friend, 'secret.md')).toBe(false);
		expect(await rows(friend)).toBe(0);
	});
});

describe('favourites in a shared folder', () => {
	it('belong to each person: the owner and the recipient have their own', async () => {
		await service.writeNote(siteScope(owner), 'Viagem/plano.md', 'p');
		await service.writeNote(siteScope(owner), 'Viagem/mala.md', 'm');
		await shareWithFriend('Viagem');

		await setFavourite(owner, 'Viagem/plano.md', true);
		await setFavourite(friend, '@Viagem/mala.md', true);
		expect(await paths(owner)).toEqual(['Viagem/plano.md']);
		expect(await paths(friend)).toEqual(['@Viagem/mala.md']);
		expect(await isFavourite(friend, '@Viagem/plano.md')).toBe(false);

		await setFavourite(friend, '@Viagem/plano.md', true);
		await setFavourite(owner, 'Viagem/plano.md', false);
		expect(await paths(owner)).toEqual([]);
		expect(await paths(friend)).toEqual(['@Viagem/mala.md', '@Viagem/plano.md']);
	});

	it('disappear when the share is revoked, and do not come back with a new share', async () => {
		await service.writeNote(siteScope(owner), 'Viagem/plano.md', 'p');
		const shareId = await shareWithFriend('Viagem');
		await setFavourite(friend, '@Viagem/plano.md', true);
		await setFavourite(owner, 'Viagem/plano.md', true);

		await revokeShare(owner, shareId);
		expect(await paths(friend)).toEqual([]);
		expect(await rows(friend)).toBe(0);
		// The owner's own favourite stays.
		expect(await paths(owner)).toEqual(['Viagem/plano.md']);

		await shareWithFriend('Viagem');
		expect(await paths(friend)).toEqual([]);
	});

	it('disappear when the recipient removes the share', async () => {
		await service.writeNote(siteScope(owner), 'Viagem/plano.md', 'p');
		const shareId = await shareWithFriend('Viagem');
		await setFavourite(friend, '@Viagem/plano.md', true);
		await leaveShare(friend, shareId);
		expect(await paths(friend)).toEqual([]);
		expect(await rows(friend)).toBe(0);
	});

	it('hide notes of a private sub-folder, and the whole share once it is made private', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Viagem/plano.md', 'p');
		await service.writeNote(site, 'Viagem/Dinheiro/contas.md', 'c');
		await shareWithFriend('Viagem');
		await setFavourite(friend, '@Viagem/plano.md', true);
		await setFavourite(friend, '@Viagem/Dinheiro/contas.md', true);
		expect(await paths(friend)).toEqual(['@Viagem/Dinheiro/contas.md', '@Viagem/plano.md']);

		await service.setFolderFlags(owner, 'Viagem/Dinheiro', { isPrivate: true });
		expect(await paths(friend)).toEqual(['@Viagem/plano.md']);
		expect(await isFavourite(friend, '@Viagem/Dinheiro/contas.md')).toBe(false);
		await expect(setFavourite(friend, '@Viagem/Dinheiro/contas.md', false)).rejects.toBeInstanceOf(
			NoteError
		);

		await service.setFolderFlags(owner, 'Viagem/Dinheiro', { isPrivate: false });
		await service.setFolderFlags(owner, 'Viagem', { isPrivate: true });
		expect(await paths(friend)).toEqual([]);
	});

	it('hide a note the owner moves out of the shared folder, and follow it back', async () => {
		await service.writeNote(siteScope(owner), 'Viagem/plano.md', 'p');
		await shareWithFriend('Viagem');
		await setFavourite(friend, '@Viagem/plano.md', true);
		await service.moveNote(siteScope(owner), 'Viagem/plano.md', 'Privado/plano.md');
		expect(await paths(friend)).toEqual([]);
		await service.moveNote(siteScope(owner), 'Privado/plano.md', 'Viagem/Sub/plano.md');
		expect(await paths(friend)).toEqual(['@Viagem/Sub/plano.md']);
	});
});

describe('favourites follow the note', () => {
	it('through a rename, a move and a folder rename', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Work/plan.md', 'p');
		await setFavourite(owner, 'Work/plan.md', true);
		await ws.moveNote(site, 'Work/plan.md', 'Work/roadmap.md');
		expect(await paths(owner)).toEqual(['Work/roadmap.md']);
		await ws.moveNote(site, 'Work/roadmap.md', 'Later/roadmap.md');
		await ws.renameFolder(site, 'Later', 'Someday');
		expect(await paths(owner)).toEqual(['Someday/roadmap.md']);
		expect(await isFavourite(owner, 'Someday/roadmap.md')).toBe(true);
	});

	it('leave with the recycle bin, come back on restore, and go on a delete for good', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'a.md', 'a');
		await service.writeNote(site, 'b.md', 'b');
		await setFavourite(owner, 'a.md', true);
		await setFavourite(owner, 'b.md', true);

		await service.deleteNote(site, 'a.md');
		expect(await paths(owner)).toEqual(['b.md']);
		// A new note at the same path is another note: not a favourite.
		await service.writeNote(site, 'a.md', 'new');
		expect(await isFavourite(owner, 'a.md')).toBe(false);

		const [trashed] = await listTrash(owner);
		const { path } = await restoreFromTrash(owner, trashed.id);
		expect(path).toBe('a (restored).md');
		expect(await paths(owner)).toEqual(['a (restored).md', 'b.md']);

		await service.deleteNote(site, 'b.md');
		const [gone] = await listTrash(owner);
		await purgeFromTrash(owner, gone.id);
		expect(await paths(owner)).toEqual(['a (restored).md']);
		expect(await rows(owner)).toBe(1);
	});

	it('of a share: a note the recipient deletes comes back when the owner restores it', async () => {
		await service.writeNote(siteScope(owner), 'Viagem/plano.md', 'p');
		await shareWithFriend('Viagem');
		await setFavourite(friend, '@Viagem/plano.md', true);
		await ws.deleteNote(siteScope(friend), '@Viagem/plano.md');
		expect(await paths(friend)).toEqual([]);
		const [trashed] = await listTrash(owner);
		await restoreFromTrash(owner, trashed.id);
		expect(await paths(friend)).toEqual(['@Viagem/plano.md']);
	});
});

describe('deleting an account', () => {
	it("takes the person's favourites, and others' favourites of the person's notes", async () => {
		await service.writeNote(siteScope(owner), 'Viagem/plano.md', 'p');
		await service.writeNote(siteScope(friend), 'mine.md', 'm');
		await shareWithFriend('Viagem');
		await setFavourite(friend, '@Viagem/plano.md', true);
		await setFavourite(friend, 'mine.md', true);
		await setFavourite(owner, 'Viagem/plano.md', true);

		await db.delete(user).where(eq(user.id, owner));
		expect(await paths(friend)).toEqual(['mine.md']);
		expect(await rows(friend)).toBe(1);
		expect(await rows(owner)).toBe(0);

		await db.delete(user).where(eq(user.id, friend));
		expect(await rows(friend)).toBe(0);
	});
});

describe('favourites in a team space', () => {
	const config: PlansConfig = {
		defaultPlan: 'free',
		plans: {
			free: {
				notes: null,
				notesPerAcceptedInvite: 0,
				notesMax: null,
				assistants: null,
				historyDays: null,
				sharedFolders: null,
				warnAtNotes: [],
				checkout: false
			}
		},
		teams: {
			memberPlan: 'free',
			minSeats: 3,
			maxSeats: null,
			trial: { days: 21, seats: 4 },
			checkout: true
		}
	};
	beforeEach(() => setPlansConfigForTests(config));
	afterEach(() => setPlansConfigForTests(undefined));

	async function team() {
		const admin = await createUser('Admin');
		await createTeam({
			creatorId: admin,
			name: `Equipa ${Math.random().toString(36).slice(2, 8)}`,
			trial: true
		});
		const members: string[] = [];
		for (const id of [friend, owner]) {
			const { invitation } = await inviteMember(admin, await emailOf(id));
			await acceptInvitation(id, invitation.id);
			members.push(id);
		}
		const mount = `@${(await teamFor(admin))!.mount}`;
		await ws.writeNote(siteScope(admin), `${mount}/menu.md`, 'm');
		return { admin, mount };
	}

	it('are per member, and go when the member leaves or is removed', async () => {
		const { admin, mount } = await team();
		await setFavourite(friend, `${mount}/menu.md`, true);
		await setFavourite(admin, `${mount}/menu.md`, true);
		expect(await paths(friend)).toEqual([`${mount}/menu.md`]);
		expect(await paths(owner)).toEqual([]);

		await leaveTeam(friend);
		expect(await paths(friend)).toEqual([]);
		expect(await rows(friend)).toBe(0);
		expect(await paths(admin)).toEqual([`${mount}/menu.md`]);

		await setFavourite(owner, `${mount}/menu.md`, true);
		await removeMember(admin, owner);
		expect(await paths(owner)).toEqual([]);
		expect(await rows(owner)).toBe(0);
	});
});
