import { eq } from 'drizzle-orm';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { buildMcpServer } from '#lib/server/mcp/server.ts';
import {
	listTrash,
	purgeFromTrash,
	restoreFromTrash,
	restoreVersion
} from '#lib/server/notes/history.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { actionError } from '#lib/server/notes/site.ts';
import { exportNotebook, importZip } from '#lib/server/notes/transfer.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { applyTemplate } from '#lib/server/onboarding/templates.ts';
import { setPlansConfigForTests, type PlanLimits, type PlansConfig } from './config';
import { storedBytes, StorageFullError } from './plans';

/** A test cap, far below any real one. */
const CAP = 100;

const unlimited: PlanLimits = {
	notes: null,
	notesPerAcceptedInvite: 0,
	notesMax: null,
	assistants: null,
	historyDays: null,
	sharedFolders: null,
	warnAtNotes: [],
	checkout: false
};

function plans(storageBytes?: number | null): PlansConfig {
	return {
		defaultPlan: 'personal',
		plans: { personal: storageBytes === undefined ? unlimited : { ...unlimited, storageBytes } }
	};
}

const text = (bytes: number) => 'x'.repeat(bytes);

let userId: string;
let site: Scope;

beforeEach(async () => {
	setPlansConfigForTests(plans(CAP));
	userId = await createUser();
	site = siteScope(userId);
});
afterEach(() => setPlansConfigForTests(undefined));

async function emailOf(id: string): Promise<string> {
	return (await db.select({ e: user.email }).from(user).where(eq(user.id, id)))[0].e;
}

/** Calls one connector tool as an assistant with write access to the whole notebook. */
async function callTool(name: string, args: Record<string, unknown>) {
	const server = buildMcpServer(
		{ userId, connectionId: null, canWrite: true, folderPaths: null, agent: true },
		[]
	);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'storage-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		const result = await client.callTool({ name, arguments: args });
		const [first] = result.content as { type: string; text: string }[];
		return { isError: Boolean(result.isError), text: first?.text ?? '' };
	} finally {
		await client.close();
		await server.close();
	}
}

describe('storage cap: off', () => {
	it('is off when no plan sets it', async () => {
		setPlansConfigForTests(plans());
		await service.writeNote(site, 'big.md', text(CAP * 3));
		await service.editNote(site, 'big.md', { operation: 'append', content: text(CAP) });
		expect(await storedBytes(userId)).toBe(CAP * 4 + 1);
	});

	it('is off when the plan sets null', async () => {
		setPlansConfigForTests(plans(null));
		await service.writeNote(site, 'big.md', text(CAP * 3));
		expect(await storedBytes(userId)).toBe(CAP * 3);
	});

	it('does not exist on a self-hosted install, whatever was configured before', async () => {
		setPlansConfigForTests(null);
		await service.writeNote(site, 'big.md', text(CAP * 3));
		await service.writeNote(site, 'other.md', text(CAP * 3));
		await importZip(userId, zipSync({ 'z.md': strToU8(text(CAP)) }), { overwrite: false });
		expect(await storedBytes(userId)).toBe(CAP * 7);
	});
});

describe('storage cap: what counts', () => {
	it('counts live notes, the recycle bin and starter-vault notes, never versions', async () => {
		await service.writeNote(site, 'a.md', text(10));
		await service.writeNote(site, 'a.md', text(20));
		await service.writeNote(site, 'b.md', text(5));
		await service.deleteNote(site, 'b.md');
		await service.writeNote(site, 'c.md', text(7), { template: true });
		expect(await storedBytes(userId)).toBe(32);
	});

	it('counts bytes of UTF-8, not characters', async () => {
		await service.writeNote(site, 'a.md', 'çã');
		expect(await storedBytes(userId)).toBe(4);
	});

	it('counts what a recipient writes in a shared folder for its owner, and refuses it when full', async () => {
		await service.writeNote(site, 'Shared/a.md', text(CAP - 10));
		const friend = await createUser();
		const [folderId] = await service.folderIdsByPath(userId, ['Shared']);
		await shareAccepted({
			ownerId: userId,
			folderId,
			email: await emailOf(friend),
			access: 'write'
		});
		await ws.writeNote(siteScope(friend), '@Shared/b.md', text(10));
		expect(await storedBytes(userId)).toBe(CAP);
		expect(await storedBytes(friend)).toBe(0);
		// The friend's own notebook is not the one that is full.
		await service.writeNote(siteScope(friend), 'mine.md', text(CAP));

		const refused = ws.writeNote(siteScope(friend), '@Shared/c.md', 'x');
		await expect(refused).rejects.toBeInstanceOf(StorageFullError);
		const err = await refused.catch((e: unknown) => e);
		expect(actionError(err, true)).toEqual({ code: 'storage_full_shared' });
	});
});

describe('storage cap: refusals', () => {
	it('refuses a new note that would go over the cap, and any new note once it is full', async () => {
		await service.writeNote(site, 'a.md', text(CAP - 10));
		await expect(service.writeNote(site, 'b.md', text(11))).rejects.toBeInstanceOf(
			StorageFullError
		);
		await service.writeNote(site, 'b.md', text(10));
		expect(await storedBytes(userId)).toBe(CAP);
		await expect(service.writeNote(site, 'c.md', '')).rejects.toBeInstanceOf(StorageFullError);
	});

	it('refuses an edit that makes the content longer beyond the cap', async () => {
		// Appending adds a line break before the text.
		await service.writeNote(site, 'a.md', text(CAP - 6));
		await service.editNote(site, 'a.md', { operation: 'append', content: text(5) });
		expect(await storedBytes(userId)).toBe(CAP);
		await expect(
			service.editNote(site, 'a.md', { operation: 'append', content: 'y' })
		).rejects.toBeInstanceOf(StorageFullError);
		await expect(service.writeNote(site, 'a.md', text(CAP + 1))).rejects.toBeInstanceOf(
			StorageFullError
		);
		expect((await service.readNote(site, 'a.md')).content).toBe(`${text(CAP - 6)}\n${text(5)}`);
	});

	it('refuses restoring a longer version once full', async () => {
		await service.writeNote(site, 'a.md', text(CAP));
		await service.writeNote(site, 'a.md', text(10));
		await service.writeNote(site, 'b.md', text(CAP - 10));
		await expect(restoreVersion(userId, 'a.md', 1)).rejects.toBeInstanceOf(StorageFullError);
		// Restoring a version no longer than the current content stays possible.
		await restoreVersion(userId, 'a.md', 2);
	});

	it('refuses a starter vault, keeping it on offer', async () => {
		await service.writeNote(site, 'a.md', text(CAP));
		expect(await applyTemplate(userId, 'llm-wiki', 'en')).toEqual({
			created: [],
			storageFull: true
		});
	});

	it('stops starter notes at the first that does not fit, keeping those before it', async () => {
		await service.writeNote(site, 'a.md', text(CAP - 15));
		const notes = [
			{ path: 'T/b.md', content: text(10) },
			{ path: 'T/c.md', content: text(10) },
			{ path: 'T/d.md', content: text(1) }
		];
		expect(await service.createTemplateNotes(userId, notes)).toEqual({
			created: ['T/b.md'],
			storageFull: true
		});
		expect((await service.listNotes(site)).map((n) => n.path).sort()).toEqual(['T/b.md', 'a.md']);
		expect(await storedBytes(userId)).toBe(CAP - 5);
	});

	it('stops an import at the cap and keeps what was imported', async () => {
		await service.writeNote(site, 'a.md', text(CAP - 15));
		const zip = zipSync({
			'b.md': strToU8(text(10)),
			'c.md': strToU8(text(10)),
			'd.md': strToU8(text(1))
		});
		const result = await importZip(userId, zip, { overwrite: false });
		expect(result).toMatchObject({ created: 1, storageFull: true });
		expect((await service.listNotes(site)).map((n) => n.path)).toEqual(['a.md', 'b.md']);
	});

	it('refuses with a clear message that never names the cap', async () => {
		await service.writeNote(site, 'a.md', text(CAP));
		const err = await service.writeNote(site, 'b.md', 'x').catch((e: unknown) => e);
		expect(err).toBeInstanceOf(StorageFullError);
		expect(err).toMatchObject({ code: 'storage_full' });
		expect((err as Error).message).toContain('storage limit');
		expect((err as Error).message).not.toContain(String(CAP));
		expect(actionError(err, false)).toEqual({ code: 'storage_full' });
	});
});

describe('storage cap: what keeps working when full', () => {
	beforeEach(async () => {
		await service.writeNote(site, 'Folder/a.md', `${text(CAP - 20)}\n[[b]]`);
		await service.writeNote(site, 'b.md', text(14));
	});

	it('reads, exports and edits that do not make a note longer', async () => {
		expect(await storedBytes(userId)).toBe(CAP);
		expect((await service.readNote(site, 'b.md')).content).toBe(text(14));
		expect(Object.keys(unzipSync(await exportNotebook(userId, 'n'))).sort()).toEqual([
			'n/Folder/a.md',
			'n/b.md'
		]);
		await service.writeNote(site, 'b.md', `${'y'.repeat(12)}ab`);
		await service.editNote(site, 'b.md', { operation: 'replace', oldText: 'ab', content: 'c' });
		expect(await storedBytes(userId)).toBe(CAP - 1);
	});

	it('moves a note when no link grows, and refuses a move whose link rewrite would', async () => {
		await service.moveNote(site, 'b.md', 'c.md');
		await expect(service.moveNote(site, 'c.md', 'Folder/longer-name.md')).rejects.toBeInstanceOf(
			StorageFullError
		);
	});

	it('frees space only when a note leaves the recycle bin for good; restoring is free', async () => {
		await service.deleteNote(site, 'b.md');
		await expect(service.writeNote(site, 'new.md', 'x')).rejects.toBeInstanceOf(StorageFullError);
		const [trashed] = await listTrash(userId);
		await restoreFromTrash(userId, trashed.id);
		await service.deleteNote(site, 'b.md');
		await purgeFromTrash(userId, (await listTrash(userId))[0].id);
		await service.writeNote(site, 'new.md', 'x');
	});

	it('answers a connector write with a storage_full tool error, and keeps reads working', async () => {
		const write = await callTool('write_note', { path: 'new.md', content: 'x' });
		expect(write.isError).toBe(true);
		expect(write.text).toMatch(/^storage_full: This notebook has reached the storage limit/);

		const edit = await callTool('edit_note', { path: 'b.md', content: 'more' });
		expect(edit).toMatchObject({ isError: true });
		expect(edit.text).toMatch(/^storage_full:/);

		const shorter = await callTool('write_note', { path: 'b.md', content: 'short' });
		expect(shorter.isError).toBe(false);
		const read = await callTool('read_note', { path: 'b.md' });
		expect(read.isError).toBe(false);
		expect(read.text).toContain('short');
	});
});
