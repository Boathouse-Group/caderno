import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { favourite, user } from '#lib/server/db/schema.ts';
import { setFavourite } from '#lib/server/notes/favourites.ts';
import {
	markActivatedIfAgentNote,
	markDemoCreated,
	markFirstAgentNote,
	markFirstCall,
	markFirstSignIn,
	markTemplateUsed
} from '#lib/server/onboarding/milestones.ts';
import { listTrash, purgeFromTrash, restoreFromTrash } from '#lib/server/notes/history.ts';
import { acceptShare, createShare, declineShare } from '#lib/server/sharing/sharing.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { acceptInvitation, createTeam, inviteMember, teamFor } from '#lib/server/teams/teams.ts';
import { setTreeOrder } from './order';
import { siteScope } from './scope';
import * as service from './service';
import { notebookStamp } from './stamp';
import * as ws from './workspace';

/*
 * The notes view's cheap check: the stamp changes with every change a person can see, and with
 * nothing they cannot see.
 */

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

async function emailOf(id: string): Promise<string> {
	return (await db.select({ e: user.email }).from(user).where(eq(user.id, id)))[0].e;
}

/** Runs a change and says whether the person's stamp moved. */
async function changes(userId: string, change: () => Promise<unknown>): Promise<boolean> {
	const before = await notebookStamp(userId);
	await change();
	return (await notebookStamp(userId)) !== before;
}

describe('the stamp of one’s own notebook', () => {
	it('stays the same while nothing changes', async () => {
		const me = await createUser('Ana');
		await ws.writeNote(siteScope(me), 'Casa/Obras.md', 'x');
		expect(await notebookStamp(me)).toBe(await notebookStamp(me));
		expect(await notebookStamp(me)).toMatch(/^[\w-]{22}$/);
	});

	it('changes on every note write, move and delete', async () => {
		const me = await createUser('Ana');
		const site = siteScope(me);
		await ws.writeNote(site, 'Casa/Obras.md', 'x');
		await ws.writeNote(site, 'Casa/Sala.md', 'y');
		expect(await changes(me, () => ws.writeNote(site, 'Casa/Nova.md', 'nova'))).toBe(true);
		expect(await changes(me, () => ws.writeNote(site, 'Casa/Obras.md', 'outra'))).toBe(true);
		expect(
			await changes(me, () =>
				ws.editNote(site, 'Casa/Sala.md', { content: '!', operation: 'append' })
			)
		).toBe(true);
		expect(await changes(me, () => ws.moveNote(site, 'Casa/Sala.md', 'Casa/Quarto.md'))).toBe(true);
		expect(await changes(me, () => ws.deleteNote(site, 'Casa/Nova.md'))).toBe(true);
	});

	it('changes on every folder create, rename, move, mark and delete', async () => {
		const me = await createUser('Ana');
		const site = siteScope(me);
		await ws.createFolder(site, 'Arquivo');
		expect(await changes(me, () => ws.createFolder(site, 'Casa'))).toBe(true);
		expect(await changes(me, () => ws.renameFolder(site, 'Casa', 'Lar'))).toBe(true);
		expect(await changes(me, () => ws.renameFolder(site, 'Lar', 'Arquivo/Lar'))).toBe(true);
		expect(
			await changes(me, () => service.setFolderFlags(me, 'Arquivo', { isProtected: true }))
		).toBe(true);
		expect(await changes(me, () => ws.deleteFolder(site, 'Arquivo/Lar'))).toBe(true);
	});

	it('does not change with someone else’s notebook', async () => {
		const me = await createUser('Ana');
		const other = await createUser('Rui');
		await ws.writeNote(siteScope(me), 'Casa.md', 'x');
		expect(await changes(me, () => ws.writeNote(siteScope(other), 'Casa.md', 'y'))).toBe(false);
		expect(await changes(me, () => ws.createFolder(siteScope(other), 'Pasta'))).toBe(false);
	});
});

describe('the stamp of the person’s favourites, recycle bin and invitations', () => {
	it('changes when a favourite is set or removed, in this tab or another', async () => {
		const me = await createUser('Ana');
		await ws.writeNote(siteScope(me), 'Casa.md', 'x');
		await ws.writeNote(siteScope(me), 'Obras.md', 'y');
		expect(await changes(me, () => setFavourite(me, 'Casa.md', true))).toBe(true);
		expect(await changes(me, () => setFavourite(me, 'Obras.md', true))).toBe(true);
		expect(await changes(me, () => setFavourite(me, 'Casa.md', false))).toBe(true);
		expect(await changes(me, () => setFavourite(me, 'Casa.md', false))).toBe(false);
	});

	it('does not change with someone else’s favourites', async () => {
		const me = await createUser('Ana');
		const other = await createUser('Rui');
		await ws.writeNote(siteScope(other), 'Casa.md', 'x');
		expect(await changes(me, () => setFavourite(other, 'Casa.md', true))).toBe(false);
	});

	it('changes when a note goes to the recycle bin, comes back or is removed for good', async () => {
		const me = await createUser('Ana');
		const site = siteScope(me);
		await ws.writeNote(site, 'Casa.md', 'x');
		await ws.writeNote(site, 'Obras.md', 'y');
		expect(await changes(me, () => ws.deleteNote(site, 'Casa.md'))).toBe(true);
		await ws.deleteNote(site, 'Obras.md');
		const [first, second] = await listTrash(me);
		expect(await changes(me, () => purgeFromTrash(me, first.id))).toBe(true);
		expect(await changes(me, () => restoreFromTrash(me, second.id))).toBe(true);
		expect(await changes(me, () => ws.deleteNote(site, second.path))).toBe(true);
	});

	it('does not change with the recycle bin of someone else', async () => {
		const me = await createUser('Ana');
		const other = await createUser('Rui');
		await ws.writeNote(siteScope(other), 'Casa.md', 'x');
		expect(await changes(me, () => ws.deleteNote(siteScope(other), 'Casa.md'))).toBe(false);
	});

	describe('a share waiting for an answer', () => {
		let owner: string;
		let me: string;
		let folderId: string;
		beforeEach(async () => {
			owner = await createUser('Dono');
			me = await createUser('Rui');
			await ws.writeNote(siteScope(owner), 'Projetos/Plano.md', 'plano');
			folderId = (await service.folderIdsByPath(owner, ['Projetos']))[0];
		});

		it('changes when it arrives and when it is answered', async () => {
			const email = await emailOf(me);
			const invite = () => createShare({ ownerId: owner, folderId, email, access: 'read' });
			let id = '';
			expect(
				await changes(me, async () => {
					id = (await invite()).share.id;
				})
			).toBe(true);
			expect(await changes(me, () => declineShare(me, id))).toBe(true);
			expect(await changes(me, invite)).toBe(true);
			expect(await changes(me, () => acceptShare(me, id))).toBe(true);
		});

		it('changes when the owner makes the folder private, which hides it', async () => {
			await createShare({ ownerId: owner, folderId, email: await emailOf(me), access: 'read' });
			expect(
				await changes(me, () => service.setFolderFlags(owner, 'Projetos', { isPrivate: true }))
			).toBe(true);
		});

		it('does not change for a share addressed to someone else or to an address with no account', async () => {
			const email = await emailOf(await createUser('Eva'));
			const invite = (to: string) => () =>
				createShare({ ownerId: owner, folderId, email: to, access: 'read' });
			expect(await changes(me, invite(email))).toBe(false);
			expect(await changes(me, invite('sem.conta@example.com'))).toBe(false);
		});
	});
});

describe('the stamp of the start page’s onboarding', () => {
	it('changes when a milestone the start page shows is reached, in another tab or by the assistant', async () => {
		const me = await createUser('Ana');
		await ws.writeNote(siteScope(me), 'Ideias.md', 'x');
		expect(await changes(me, () => markFirstCall(me))).toBe(true);
		expect(await changes(me, () => markFirstAgentNote(me, 'Ideias.md'))).toBe(true);
		expect(await changes(me, () => markActivatedIfAgentNote(me, 'Ideias.md'))).toBe(true);
		expect(await changes(me, () => markTemplateUsed(me, 'personal'))).toBe(true);
	});

	it('changes when another device changes the order of the sidebar, and only then', async () => {
		const me = await createUser('Ana');
		const other = await createUser('Rui');
		// By name, with the folders first, is the order without a choice.
		expect(await changes(me, () => setTreeOrder(me, { order: 'name' }))).toBe(false);
		expect(await changes(me, () => setTreeOrder(me, { folderPosition: 'first' }))).toBe(false);
		expect(await changes(me, () => setTreeOrder(me, { order: 'changed' }))).toBe(true);
		expect(await changes(me, () => setTreeOrder(me, { order: 'changed' }))).toBe(false);
		expect(await changes(me, () => setTreeOrder(me, { order: 'created' }))).toBe(true);
		expect(await changes(me, () => setTreeOrder(me, { order: 'created' }))).toBe(false);
		expect(await changes(me, () => setTreeOrder(me, { folderPosition: 'last' }))).toBe(true);
		expect(await changes(me, () => setTreeOrder(me, { folderPosition: 'mixed' }))).toBe(true);
		expect(await changes(me, () => setTreeOrder(me, { folderPosition: 'mixed' }))).toBe(false);
		expect(
			await changes(me, () => setTreeOrder(other, { order: 'changed', folderPosition: 'last' }))
		).toBe(false);
		expect(await changes(me, () => setTreeOrder(me, { order: 'name' }))).toBe(true);
		expect(await changes(me, () => setTreeOrder(me, { folderPosition: 'first' }))).toBe(true);
	});

	it('does not change with milestones the start page does not show, nor with someone else’s', async () => {
		const me = await createUser('Ana');
		const other = await createUser('Rui');
		expect(await changes(me, () => markFirstSignIn(me))).toBe(false);
		expect(await changes(me, () => markDemoCreated(me))).toBe(false);
		expect(await changes(me, () => markFirstCall(other))).toBe(false);
	});
});

describe('the stamp through a share', () => {
	let owner: string;
	let reader: string;
	beforeEach(async () => {
		owner = await createUser('Ana');
		reader = await createUser('Rui');
		const site = siteScope(owner);
		await ws.writeNote(site, 'Projetos/Plano.md', 'plano');
		await ws.writeNote(site, 'Projetos/Segredo/Notas.md', 'segredo');
		await ws.writeNote(site, 'Pessoal/Diario.md', 'diário');
		await service.setFolderFlags(owner, 'Projetos/Segredo', { isPrivate: true });
	});

	async function share() {
		return shareAccepted({
			ownerId: owner,
			folderId: (await service.folderIdsByPath(owner, ['Projetos']))[0],
			email: await emailOf(reader),
			access: 'write'
		});
	}

	it('changes when the share is accepted, and with every change inside it', async () => {
		expect(await changes(reader, share)).toBe(true);
		const site = siteScope(owner);
		expect(await changes(reader, () => ws.writeNote(site, 'Projetos/Plano.md', 'novo'))).toBe(true);
		expect(await changes(reader, () => ws.writeNote(site, 'Projetos/Obra.md', 'obra'))).toBe(true);
		expect(await changes(reader, () => ws.createFolder(site, 'Projetos/Fornecedores'))).toBe(true);
		expect(
			await changes(reader, () =>
				ws.renameFolder(site, 'Projetos/Fornecedores', 'Projetos/Clientes')
			)
		).toBe(true);
		expect(await changes(reader, () => ws.deleteNote(site, 'Projetos/Obra.md'))).toBe(true);
		// The recipient's own changes inside the share too.
		expect(
			await changes(reader, () => ws.writeNote(siteScope(reader), '@Projetos/Rui.md', 'olá'))
		).toBe(true);
	});

	it('never changes when the owner writes outside the share or in a private folder inside it', async () => {
		await share();
		const site = siteScope(owner);
		expect(await changes(reader, () => ws.writeNote(site, 'Pessoal/Diario.md', 'hoje'))).toBe(
			false
		);
		expect(await changes(reader, () => ws.writeNote(site, 'Fora.md', 'fora'))).toBe(false);
		expect(await changes(reader, () => ws.createFolder(site, 'Pessoal/Viagens'))).toBe(false);
		expect(await changes(reader, () => ws.deleteNote(site, 'Fora.md'))).toBe(false);
		expect(
			await changes(reader, () => ws.writeNote(site, 'Projetos/Segredo/Notas.md', 'mais'))
		).toBe(false);
		expect(
			await changes(reader, () => ws.writeNote(site, 'Projetos/Segredo/Outra.md', 'nova'))
		).toBe(false);
		expect(await changes(reader, () => ws.createFolder(site, 'Projetos/Segredo/Sub'))).toBe(false);
		// The owner sees every one of those.
		expect(await changes(owner, () => ws.writeNote(site, 'Pessoal/Diario.md', 'amanhã'))).toBe(
			true
		);
	});

	it('never changes with the owner’s writes to a favourite the reader can no longer see', async () => {
		await share();
		const site = siteScope(owner);
		const secret = await ws.noteIdAt(site, 'Projetos/Segredo/Notas.md');
		await db.insert(favourite).values({ userId: reader, noteId: secret });
		expect(await changes(reader, () => ws.deleteNote(site, 'Projetos/Segredo/Notas.md'))).toBe(
			false
		);
		// A favourite in the share itself counts.
		const plan = await ws.noteIdAt(site, 'Projetos/Plano.md');
		expect(
			await changes(reader, () => db.insert(favourite).values({ userId: reader, noteId: plan }))
		).toBe(true);
	});

	it('tells the open note when it is protected or unprotected, to the owner and to the recipient', async () => {
		await share();
		const rui = siteScope(reader);
		const ana = siteScope(owner);
		const before = {
			rui: await ws.noteVersionAt(rui, '@Projetos/Plano.md'),
			ana: await ws.noteVersionAt(ana, 'Projetos/Plano.md')
		};
		await service.setNoteProtected(owner, 'Projetos/Plano.md', true);
		const after = {
			rui: await ws.noteVersionAt(rui, '@Projetos/Plano.md'),
			ana: await ws.noteVersionAt(ana, 'Projetos/Plano.md')
		};
		expect(after.rui).not.toEqual(before.rui);
		expect(after.ana).not.toEqual(before.ana);
		// The recipient may no longer change it; the owner still may, on the site.
		expect(after.rui).toMatchObject({ isProtected: true, canChange: false });
		expect(after.ana).toMatchObject({ isProtected: true, canChange: true });
		await service.setNoteProtected(owner, 'Projetos/Plano.md', false);
		expect(await ws.noteVersionAt(rui, '@Projetos/Plano.md')).toEqual(before.rui);
		expect(await ws.noteVersionAt(ana, 'Projetos/Plano.md')).toEqual(before.ana);
		// A protected folder takes the change from the recipient too.
		await service.setFolderFlags(owner, 'Projetos', { isProtected: true });
		expect(await ws.noteVersionAt(rui, '@Projetos/Plano.md')).toMatchObject({
			isProtected: false,
			canChange: false
		});
	});

	it('gives the open note’s id and version, and null once it is gone or out of reach', async () => {
		await share();
		const rui = siteScope(reader);
		const plan = await ws.readNote(rui, '@Projetos/Plano.md');
		const at = (version: number, path = '@Projetos/Plano.md') => ({
			id: plan.id,
			path,
			version,
			isProtected: false,
			canChange: true
		});
		expect(await ws.noteVersionAt(rui, '@Projetos/Plano.md')).toEqual(at(plan.version));
		await ws.writeNote(siteScope(owner), 'Projetos/Plano.md', 'novo');
		expect(await ws.noteVersionAt(rui, '@Projetos/Plano')).toEqual(at(plan.version + 1));
		expect(await ws.noteVersionAt(rui, '@Projetos/Segredo/Notas.md')).toBeNull();
		expect(await ws.noteVersionAt(rui, '@Outro/Plano.md')).toBeNull();
		expect(await ws.noteVersionAt(rui, '@Projetos/../Pessoal/Diario.md')).toBeNull();
		await ws.moveNote(siteScope(owner), 'Projetos/Plano.md', 'Projetos/Meta.md');
		expect(await ws.noteVersionAt(rui, '@Projetos/Plano.md')).toBeNull();
		expect(await ws.noteVersionAt(siteScope(owner), 'Projetos/Meta.md')).toEqual(
			at(plan.version + 2, 'Projetos/Meta.md')
		);
		// Another note written at the old path is told apart by its id, whatever its version.
		await ws.writeNote(siteScope(owner), 'Projetos/Plano.md', 'outro');
		const other = await ws.noteVersionAt(rui, '@Projetos/Plano.md');
		expect(other?.version).toBe(1);
		expect(other?.id).not.toBe(plan.id);
	});

	it('gives the open note’s new path once the share has another place', async () => {
		await share();
		const rui = siteScope(reader);
		const before = await ws.noteVersionAt(rui, '@Projetos/Plano.md');
		await ws.createFolder(rui, 'Trabalho');
		expect(await changes(reader, () => ws.placeSharedFolder(rui, '@Projetos', 'Trabalho'))).toBe(
			true
		);
		const after = await ws.noteVersionAt(rui, '@Projetos/Plano.md');
		expect(after).toEqual({ ...before, path: 'Trabalho/Projetos/Plano.md' });
		// The note page shows the path of its own load, so the two differ and it loads again.
		expect((await ws.readNote(rui, '@Projetos/Plano.md')).path).toBe(after!.path);
	});
});

describe('the stamp of a team space', () => {
	it('changes with the space and not with the members’ own notebooks', async () => {
		const admin = await createUser('Admin');
		await createTeam({
			creatorId: admin,
			name: `Equipa ${Math.random().toString(36).slice(2, 7)}`,
			trial: true
		});
		const member = await createUser('Membro');
		const { invitation } = await inviteMember(admin, await emailOf(member));
		expect(await changes(member, () => acceptInvitation(member, invitation.id))).toBe(true);
		const mount = `@${(await teamFor(admin))!.mount}`;
		const a = siteScope(admin);
		expect(await changes(member, () => ws.writeNote(a, `${mount}/Clientes/Acme.md`, 'x'))).toBe(
			true
		);
		expect(await changes(member, () => ws.createFolder(a, `${mount}/Arquivo`))).toBe(true);
		expect(await changes(member, () => ws.writeNote(a, 'Meu.md', 'só meu'))).toBe(false);
		expect(
			await changes(admin, () => ws.writeNote(siteScope(member), 'Pessoal.md', 'do membro'))
		).toBe(false);
	});
});
