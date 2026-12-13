import { and, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { hold, start, until } from '../../../../tests/helpers/locks';
import { createUser } from '../../../../tests/helpers/users';
import { createApiToken } from '#lib/server/connections.ts';
import { db } from '#lib/server/db/index.ts';
import { note, noteVersion } from '#lib/server/db/schema.ts';
import { MAX_NOTE_BYTES } from '#lib/notes/limits.ts';
import {
	getVersion,
	listActivity,
	listTrash,
	listVersions,
	purgeFromTrash,
	recordUsage,
	restoreFromTrash,
	restoreVersion
} from './history';
import { reparsePendingNotes } from './reparse';
import { NoteError, siteScope, type Scope } from './scope';
import * as notes from './service';

let userId: string;
let site: Scope;
let agent: Scope;
let connectionId: string;

beforeEach(async () => {
	userId = await createUser();
	site = siteScope(userId);
	const { connection } = await createApiToken({
		userId,
		name: 'Claude',
		access: 'write',
		folderIds: 'all'
	});
	connectionId = connection.id;
	agent = { userId, connectionId, canWrite: true, folderPaths: null, agent: true };
});

describe('versions', () => {
	it('records who made each change and restores an old version as a new one', async () => {
		await notes.writeNote(agent, 'a.md', 'one');
		await notes.editNote(site, 'a.md', { operation: 'append', content: ' two' });
		const versions = await listVersions(userId, 'a.md');
		expect(versions.map((v) => [v.version, v.kind, v.connectionName])).toEqual([
			[2, 'update', null],
			[1, 'create', 'Claude']
		]);
		expect((await getVersion(userId, 'a.md', 1)).content).toBe('one');

		const restored = await restoreVersion(userId, 'a.md', 1);
		expect(restored.version).toBe(3);
		expect((await notes.readNote(site, 'a.md')).content).toBe('one');
		expect((await listVersions(userId, 'a.md'))[0].kind).toBe('restore');
		await expect(getVersion(userId, 'a.md', 99)).rejects.toBeInstanceOf(NoteError);
	});

	it('restores a version with the one database connection its transaction has', async () => {
		await notes.writeNote(site, 'a.md', 'one');
		await notes.writeNote(site, 'a.md', 'two');
		// Every connection of the pool but one is in use until the restore ends.
		const others = await Promise.all(
			Array.from({ length: db.$client.options.max - 1 }, () => hold(() => Promise.resolve()))
		);
		const restored = start(restoreVersion(userId, 'a.md', 1));
		await until(() => Promise.resolve(restored.done)).finally(() =>
			Promise.all(others.map((release) => release()))
		);
		expect(await restored.result).toMatchObject({ ok: true, value: { version: 3 } });
	});
});

describe('the title a version page names the note by (decision 0151)', () => {
	const titleOf = async (path: string) => (await getVersion(userId, path, 1)).title;
	const unparsed = (path: string) =>
		db
			.update(note)
			.set({ pageMeta: null })
			.where(and(eq(note.ownerId, userId), eq(note.path, path)));

	it('is the title of the last parse, as the note page shows it', async () => {
		await notes.writeNote(site, 'Plan.md', '# From the heading');
		await notes.writeNote(site, 'Front.md', '---\ntitle: Front title\n---\n# A heading');
		await notes.writeNote(site, 'Plain.md', 'Words only.');
		expect(await titleOf('Plan.md')).toBe('From the heading');
		expect(await titleOf('Front.md')).toBe('Front title');
		expect(await titleOf('Plain.md')).toBe('Plain');
	});

	it('is the front matter title, else the file name, while the last parse is not stored', async () => {
		await notes.writeNote(site, 'Plan.md', '# From the heading');
		await notes.writeNote(site, 'Front.md', '---\ntitle: Front title\n---\n# A heading');
		await unparsed('Plan.md');
		await unparsed('Front.md');
		// The first `# heading` is known only from a full parse, which the page never runs here.
		expect(await titleOf('Plan.md')).toBe('Plan');
		expect(await titleOf('Front.md')).toBe('Front title');
	});
});

describe('recycle bin', () => {
	it('lists deleted notes with who deleted them, and restores them', async () => {
		await notes.writeNote(site, 'Work/gone.md', 'bye');
		await notes.deleteNote(agent, 'Work/gone.md');
		const [item] = await listTrash(userId);
		expect(item).toMatchObject({ path: 'Work/gone.md', deletedBy: 'Claude' });
		expect(await restoreFromTrash(userId, item.id)).toEqual({ path: 'Work/gone.md' });
		expect((await notes.readNote(site, 'Work/gone.md')).content).toBe('bye');
		expect(await listTrash(userId)).toEqual([]);
	});

	it('restores under a new name when the path is taken, and purges for good', async () => {
		await notes.writeNote(site, 'x.md', 'old');
		await notes.deleteNote(site, 'x.md');
		await notes.writeNote(site, 'x.md', 'new');
		const [item] = await listTrash(userId);
		expect((await restoreFromTrash(userId, item.id)).path).toBe('x (restored).md');

		await notes.deleteNote(site, 'x (restored).md');
		const [again] = await listTrash(userId);
		await purgeFromTrash(userId, again.id);
		expect(await listTrash(userId)).toEqual([]);
		await expect(purgeFromTrash(userId, again.id)).rejects.toBeInstanceOf(NoteError);
	});

	it('brings back a note without plain text pending, so the job parses it (decision 0148)', async () => {
		const state = async (path: string) => {
			const [r] = await db
				.select({
					pending: note.metaPending,
					plain: note.plainText,
					attempts: note.metaAttempts,
					retryAt: note.metaRetryAt
				})
				.from(note)
				.where(and(eq(note.ownerId, userId), eq(note.path, path)));
			return r;
		};
		await notes.writeNote(site, 'Has.md', '# Has **text**');
		await notes.writeNote(site, 'Lacks.md', '# Lacks **text**');
		await vi.waitFor(async () => {
			expect((await state('Has.md')).pending).toBe(false);
			expect((await state('Lacks.md')).pending).toBe(false);
		});
		// As a note stored before the column, whose fill has not reached it: one try counted.
		await db
			.update(note)
			.set({ plainText: null, metaAttempts: 2, metaRetryAt: new Date(Date.now() + 3_600_000) })
			.where(and(eq(note.ownerId, userId), eq(note.path, 'Lacks.md')));
		await notes.deleteNote(site, 'Has.md');
		await notes.deleteNote(site, 'Lacks.md');
		for (const item of await listTrash(userId)) await restoreFromTrash(userId, item.id);
		expect(await state('Has.md')).toMatchObject({ pending: false, plain: 'Has text' });
		expect(await state('Lacks.md')).toEqual({
			pending: true,
			plain: null,
			attempts: 0,
			retryAt: null
		});
		// The job reads the pending notes of every person: others may be pending too.
		expect((await reparsePendingNotes(new Date())).cut).toBe(0);
		expect(await state('Lacks.md')).toMatchObject({ pending: false, plain: 'Lacks text' });
	}, 30_000);

	it('never touches another person’s bin', async () => {
		await notes.writeNote(site, 'mine.md', 'x');
		await notes.deleteNote(site, 'mine.md');
		const [item] = await listTrash(userId);
		const other = await createUser();
		await expect(restoreFromTrash(other, item.id)).rejects.toBeInstanceOf(NoteError);
		await expect(purgeFromTrash(other, item.id)).rejects.toBeInstanceOf(NoteError);
	});
});

describe('changes by other people', () => {
	it('never names another person’s connection to the owner of the notes', async () => {
		const friend = await createUser();
		const { connection } = await createApiToken({
			userId: friend,
			name: 'Rui’s private laptop',
			access: 'write',
			folderIds: 'all'
		});
		// As a recipient writing in a shared folder: the owner's notebook, the friend as actor.
		const recipient: Scope = { ...agent, actorId: friend, connectionId: connection.id };
		await notes.writeNote(agent, 'Shared/a.md', 'one');
		await notes.editNote(recipient, 'Shared/a.md', { operation: 'append', content: ' two' });
		await notes.deleteNote(recipient, 'Shared/a.md');

		const [item] = await listTrash(userId);
		expect(item).toMatchObject({ deletedBy: null, byOther: true });
		// A team's admins audit the connections of members: they see the name.
		const [named] = await listTrash(userId, { others: 'named' });
		expect(named.deletedBy).toBe('Rui’s private laptop');

		await restoreFromTrash(userId, item.id);
		const versions = await listVersions(userId, 'Shared/a.md');
		const byFriend = versions.find((v) => v.kind === 'update')!;
		expect(byFriend).toMatchObject({ connectionName: null, byOther: true });
		expect(versions.find((v) => v.kind === 'create')).toMatchObject({
			connectionName: 'Claude',
			byOther: false
		});
		expect(
			(await listVersions(userId, 'Shared/a.md', 'named')).find((v) => v.kind === 'update')
				?.connectionName
		).toBe('Rui’s private laptop');
	});
});

describe('restoring a version above the note cap', () => {
	it('refuses it with a plain error and keeps the note as it is', async () => {
		const { id } = await notes.writeNote(site, 'old.md', 'small').then(async () => {
			const [row] = await db.select().from(note).where(eq(note.ownerId, userId));
			return row;
		});
		// A version saved before the cap existed.
		await db.insert(noteVersion).values({
			noteId: id,
			version: 99,
			kind: 'update',
			path: 'old.md',
			content: 'x'.repeat(MAX_NOTE_BYTES + 1),
			actorUserId: userId
		});
		await expect(restoreVersion(userId, 'old.md', 99)).rejects.toSatisfy(
			(e) => e instanceof NoteError && e.code === 'too_large'
		);
		expect((await notes.readNote(site, 'old.md')).content).toBe('small');
	});
});

describe('activity', () => {
	it('sums reads and writes per connection and lists its changes', async () => {
		await recordUsage(connectionId, 'read');
		await recordUsage(connectionId, 'read');
		await recordUsage(connectionId, 'write');
		await notes.writeNote(agent, 'b.md', 'x');
		const [a] = await listActivity(userId);
		expect(a).toMatchObject({ name: 'Claude', reads: 2, writes: 1 });
		expect(a.recent.map((r) => [r.path, r.kind])).toEqual([['b.md', 'create']]);
	});

	it('gives each change an id of its own when a path is used again', async () => {
		for (let i = 0; i < 2; i++) {
			await notes.writeNote(agent, 'b.md', 'x');
			await notes.deleteNote(agent, 'b.md');
		}
		const [a] = await listActivity(userId);
		expect(a.recent).toHaveLength(4);
		expect(new Set(a.recent.map((r) => r.id)).size).toBe(4);
	});
});
