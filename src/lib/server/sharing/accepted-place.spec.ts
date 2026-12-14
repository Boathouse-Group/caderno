import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { hold, start, until } from '../../../../tests/helpers/locks';
import { folderSharedWith } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, share, shareFormerName, user } from '#lib/server/db/schema.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import { setFolderFlags } from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { actions } from '../../../routes/(notebook)/shared/+page.server';
import { folderWaits, inOwnerFolders } from './lock';
import { acceptShare, createShare, declineShare, listMounts } from './sharing';

/*
 * The place of an invitation. The required step of a rollback (wiki/operations/rollback.md) turns a
 * placed share into an invitation that keeps its place: Rui accepts it again here.
 */
let ana: string;
let rui: string;
let site: Scope;
let shareId: string;

const row = async (id = shareId) => (await db.select().from(share).where(eq(share.id, id)))[0];
const formerNames = async () =>
	(
		await db
			.select({ name: shareFormerName.name })
			.from(shareFormerName)
			.where(eq(shareFormerName.shareId, shareId))
	).map((r) => r.name);

/** What the step of the rollback leaves of the share. */
const invited = () =>
	db
		.update(share)
		.set({
			status: 'pending',
			respondedAt: null,
			mountName: null,
			skillsAcceptedHash: null,
			skillsMountName: null,
			renamePending: false
		})
		.where(eq(share.id, shareId));

const place = (parent: string, path = '@Obra') => ws.placeSharedFolder(site, path, parent);

/** Accepts the invitation, and expects the answer to say where the share is. */
async function accepted(): Promise<string> {
	const { path } = await acceptShare(rui, shareId);
	const mount = (await listMounts(rui)).find((m) => m.shareId === shareId)!;
	expect(path).toBe(mount.place ? `${mount.place}/${mount.mount}` : `@${mount.mount}`);
	expect((await ws.readNote(site, `${path}/Plano.md`)).content).toBe('x');
	return path;
}

beforeEach(async () => {
	rui = await createUser('Rui');
	site = siteScope(rui);
	({ ownerId: ana, shareId } = await folderSharedWith(rui, 'Obra'));
	await ws.createFolder(site, 'Projetos');
});

describe('an invitation that kept its place', () => {
	it('is there again when the person accepts it', async () => {
		await place('Projetos');
		await invited();
		expect(await accepted()).toBe('Projetos/Obra');
	});

	it.each([
		['a folder of the person', () => ws.createFolder(site, 'Projetos/Obra')],
		['a folder in another case', () => ws.createFolder(site, 'Projetos/OBRA')],
		['a note of the person', () => ws.writeNote(site, 'Projetos/Obra.md', 'a minha nota')],
		[
			'another placed share',
			async () => {
				await folderSharedWith(rui, 'Obra');
				await place('Projetos');
			}
		],
		['another share, at the top', () => folderSharedWith(rui, 'Obra')]
	])('has another name when its own is the one of %s', async (_, clash) => {
		await place('Projetos');
		await invited();
		await clash();
		const before = (await ws.listFolders(site)).map((f) => f.path);
		expect(await accepted()).toBe('Projetos/Obra (Ana)');
		expect((await ws.listFolders(site)).map((f) => f.path)).toEqual(expect.arrayContaining(before));
	});

	it('never has the name of the folder of the rules', async () => {
		await place('Projetos');
		await ws.renameFolder(siteScope(ana), 'Obra', 'Skills');
		await invited();
		expect(await accepted()).toBe('Projetos/Skills (Ana)');
	});

	it('goes to the top when the path is too long there', async () => {
		const deep = `${'x'.repeat(250)}/${'y'.repeat(250)}`;
		await ws.createFolder(site, deep);
		await place(deep);
		await ws.renameFolder(siteScope(ana), 'Obra', 'Obras da casa');
		await invited();
		expect(await accepted()).toBe('@Obras da casa');
		expect((await row()).parentFolderId).toBeNull();
	});

	it('goes to the top when its folder is now among the rules of the person', async () => {
		await place('Projetos');
		await invited();
		await ws.renameFolder(site, 'Projetos', 'Skills');
		expect(await accepted()).toBe('@Obra');
		expect((await row()).parentFolderId).toBeNull();
	});

	it('waits for a change of the folders of the person, and sees what it did', async () => {
		await place('Projetos');
		await invited();
		const release = await hold(
			(tx) => tx.insert(folder).values({ ownerId: rui, path: 'Projetos/Obra' }),
			(change) => inOwnerFolders(rui, 'exclusive', change)
		);
		const accepting = start(acceptShare(rui, shareId));
		try {
			await until(() => Promise.resolve(folderWaits() > 0));
			expect(accepting.done).toBe(false);
		} finally {
			await release();
		}
		expect(await accepting.result).toMatchObject({
			ok: true,
			value: { path: 'Projetos/Obra (Ana)' }
		});
	});

	it('is where the page says it is', async () => {
		await ws.createFolder(site, 'Cofre');
		await setFolderFlags(rui, 'Cofre', { isPrivate: true });
		await place('Cofre');
		await invited();
		const answer = await actions.acceptShare({
			request: new Request('http://localhost/shared?/acceptShare', {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({ id: shareId })
			}),
			locals: { user: { id: rui } }
		} as never);
		expect(answer).toMatchObject({
			answered: { kind: 'accepted', name: 'Obra', path: 'Cofre/Obra' }
		});
	});
});

describe('a place ends with the share', () => {
	const shareAgain = async () => {
		const { folderId } = await row();
		const [{ email }] = await db.select({ email: user.email }).from(user).where(eq(user.id, rui));
		return createShare({ ownerId: ana, folderId, email, access: 'read' });
	};
	const CLEAN = { parentFolderId: null, skillsMountName: null, renamePending: false };

	beforeEach(async () => {
		await place('Projetos');
		await ws.renameFolder(siteScope(ana), 'Obra', 'Quinta');
		expect(await formerNames()).toEqual(['Obra']);
		await invited();
		await db
			.update(share)
			.set({ skillsMountName: 'Obra', renamePending: true })
			.where(eq(share.id, shareId));
	});

	it('when the person declines it', async () => {
		await declineShare(rui, shareId);
		expect(await row()).toMatchObject({ status: 'declined', ...CLEAN });
		expect(await formerNames()).toEqual([]);
		await shareAgain();
		expect(await accepted()).toBe('@Quinta');
		await expect(ws.readNote(site, '@Obra/Plano.md')).rejects.toMatchObject({ code: 'not_found' });
	});

	it('when the owner shares again what an earlier release let the person decline', async () => {
		// 1.9.0 changes only these two on a decline.
		await db
			.update(share)
			.set({ status: 'declined', respondedAt: new Date() })
			.where(eq(share.id, shareId));
		await shareAgain();
		expect(await row()).toMatchObject({ status: 'pending', ...CLEAN });
		expect(await formerNames()).toEqual([]);
		expect(await accepted()).toBe('@Quinta');
	});
});
