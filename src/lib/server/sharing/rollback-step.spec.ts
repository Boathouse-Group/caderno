import { readFileSync } from 'node:fs';
import { and, eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { callTool } from '../../../../tests/helpers/mcp';
import { folderSharedWith } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, share } from '#lib/server/db/schema.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import { setFolderFlagsById } from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { acceptShare, acceptShareSkills, listMounts, listPendingShares } from './sharing';

/*
 * The required step of a rollback to 1.9.0 (wiki/operations/rollback.md), as the page has it. That
 * release reads only shares that are `accepted` and knows no places, so what the step must leave is
 * no accepted share in a private or protected folder.
 */
const page = readFileSync('wiki/operations/rollback.md', 'utf8');
const commands = [...page.matchAll(/psql -U notebook -d notebook -c "(update share [^"]*)"/g)].map(
	(m) => m[1]
);
const step = async () => (await db.execute(sql.raw(commands[0]))).count;

let rui: string;
let site: Scope;
let agent: Scope;

async function folderId(ownerId: string, path: string): Promise<string> {
	const [row] = await db
		.select({ id: folder.id })
		.from(folder)
		.where(and(eq(folder.ownerId, ownerId), eq(folder.path, path)));
	return row.id;
}

/** Another person shares the folder `name` with Rui, who puts it in `parent`. */
async function placed(name: string, parent: string | null) {
	const { ownerId, shareId } = await folderSharedWith(rui, name);
	if (parent) await ws.placeSharedFolder(site, `@${name}`, parent);
	return { id: shareId, owner: siteScope(ownerId) };
}

const mark = async (path: string, flags: { isPrivate?: boolean; isProtected?: boolean }) =>
	setFolderFlagsById(rui, await folderId(rui, path), flags);
const rowOf = async (id: string) => (await db.select().from(share).where(eq(share.id, id)))[0];

beforeEach(async () => {
	rui = await createUser('Rui');
	site = siteScope(rui);
	agent = { ...site, agent: true };
	for (const path of ['Casa/Contas', 'Cofre/Fundo', 'Cofre2', 'Projetos']) {
		await ws.createFolder(site, path);
	}
});

describe('the required step of a rollback to 1.9.0', () => {
	it('is one command, the same for Compose and Helm', () => {
		expect(commands).toHaveLength(2);
		expect(commands[0]).toBe(commands[1]);
	});

	it('turns the shares in private and protected folders into invitations, and no others', async () => {
		const { id: hidden } = await placed('Diario', 'Cofre');
		const { id: below } = await placed('Notas', 'Cofre/Fundo');
		const { id: guarded } = await placed('Livro', 'Casa/Contas');
		const others = [
			await placed('Jardim', 'Projetos'),
			await placed('Barco', null),
			// The name of this folder only starts as the private one does.
			await placed('Horta', 'Cofre2')
		].map((s) => s.id);
		await mark('Cofre', { isPrivate: true });
		await mark('Casa', { isProtected: true });
		const before = await Promise.all(others.map(rowOf));

		await step();

		const mounts = (await listMounts(rui)).map((m) => m.shareId);
		expect(mounts.sort()).toEqual([...others].sort());
		const invitations = (await listPendingShares(rui)).map((s) => s.id);
		expect(invitations.sort()).toEqual([hidden, below, guarded].sort());
		expect(await Promise.all(others.map(rowOf))).toEqual(before);
		// A second run has nothing left to change.
		for (const id of [hidden, below, guarded]) {
			const row = await rowOf(id);
			await step();
			expect(await rowOf(id)).toEqual(row);
		}
	});

	it('leaves nothing of them that the person or an assistant can open', async () => {
		const { owner } = await placed('Diario', 'Cofre');
		await placed('Livro', 'Casa');
		await mark('Cofre', { isPrivate: true });
		await mark('Casa', { isProtected: true });
		await step();
		for (const path of ['@Diario', 'Cofre/Diario', '@Livro', 'Casa/Livro']) {
			await expect(ws.readNote(site, `${path}/Plano.md`), path).rejects.toMatchObject({
				code: 'not_found'
			});
			const read = await callTool(agent, 'read_note', { path: `${path}/Plano.md` });
			expect(read.text, path).toContain('not_found');
		}
		// The notes of the owner stay as they were.
		expect((await ws.readNote(owner, 'Diario/Plano.md')).content).toBe('x');
	});

	it('gives the share its place again when the person accepts it, hidden as before', async () => {
		const { id, owner } = await placed('Diario', 'Cofre');
		await mark('Cofre', { isPrivate: true });
		await acceptShareSkills(rui, id, 'accepted before');
		await ws.renameFolder(owner, 'Diario', 'Agenda');
		// As a process that stopped in the middle of another rename leaves it.
		await db.update(share).set({ renamePending: true }).where(eq(share.id, id));
		await step();
		expect(await rowOf(id)).toMatchObject({
			mountName: null,
			respondedAt: null,
			skillsAcceptedHash: null,
			skillsMountName: null,
			renamePending: false
		});

		await acceptShare(rui, id);

		expect((await ws.readNote(site, 'Cofre/Agenda/Plano.md')).content).toBe('x');
		expect((await callTool(agent, 'list_folders', {})).text).not.toContain('Agenda');
		const read = await callTool(agent, 'read_note', { path: '@Agenda/Plano.md' });
		expect(read.text).toContain('not_found');
	});
});
