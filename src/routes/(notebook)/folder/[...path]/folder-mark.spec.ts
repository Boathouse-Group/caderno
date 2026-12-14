import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder } from '#lib/server/db/schema.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { createShare } from '#lib/server/sharing/sharing.ts';
import { actions } from './+page.server';

afterEach(() => {
	vi.restoreAllMocks();
});

describe('a folder made private from its page', () => {
	let owner: string;
	beforeEach(async () => {
		owner = await createUser('Ana');
		await service.createFolder(siteScope(owner), 'Obra/Casa');
	});

	const row = async (path: string) => {
		const [found] = await db
			.select()
			.from(folder)
			.where(and(eq(folder.ownerId, owner), eq(folder.path, path)));
		return found;
	};
	const makePrivate = async () =>
		(await actions.flag({
			request: new Request('http://localhost/folder/Obra?/flag', {
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({
					folderId: (await row('Obra')).id,
					flag: 'private',
					value: 'true'
				})
			}),
			params: { path: 'Obra' },
			locals: { user: { id: owner, name: 'Ana', email: 'ana@example.test' } }
		} as never)) as { status?: number; data?: { markError: unknown } };

	it.each([
		['a folder inside it', 'Obra/Casa'],
		['the folder itself', 'Obra']
	])('is refused while %s is shared', async (_, path) => {
		await createShare({
			ownerId: owner,
			folderId: (await row(path)).id,
			email: 'rui@example.test',
			access: 'read'
		});
		expect(await makePrivate()).toMatchObject({
			status: 400,
			data: { markError: { code: 'private_share' } }
		});
		expect((await row('Obra')).isPrivate).toBe(false);
	});

	it('answers a mark that waited too long for the folders with a busy failure', async () => {
		vi.spyOn(service, 'setFolderFlagsById').mockRejectedValue(
			new NoteError('busy', 'The note is busy with another change')
		);
		expect(await makePrivate()).toMatchObject({
			status: 503,
			data: { markError: { code: 'busy' } }
		});
	});

	it('is made when nothing inside it is shared', async () => {
		expect((await makePrivate()).status).toBeUndefined();
		expect((await row('Obra')).isPrivate).toBe(true);
	});
});
