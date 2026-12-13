import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, share } from '#lib/server/db/schema.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import * as sharing from '#lib/server/sharing/sharing.ts';
import { actions } from './+page.server';

afterEach(() => {
	vi.restoreAllMocks();
});

describe('sharing a folder from its page', () => {
	it('answers a share that waited too long for the folders with a busy failure', async () => {
		const owner = await createUser('Ana');
		await service.createFolder(siteScope(owner), 'Obra');
		const [{ id }] = await db
			.select({ id: folder.id })
			.from(folder)
			.where(and(eq(folder.ownerId, owner), eq(folder.path, 'Obra')));
		vi.spyOn(sharing, 'createShare').mockRejectedValue(
			new NoteError('busy', 'The note is busy with another change')
		);
		const request = new Request('http://localhost/folder/Obra?/share', {
			method: 'POST',
			headers: { 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ folderId: id, email: 'rui@example.test', access: 'read' })
		});
		const failed = (await actions.share({
			request,
			locals: { user: { id: owner, name: 'Ana', email: 'ana@example.test' } }
		} as never)) as { status: number; data: { form: { errors: { folderId?: string[] } } } };
		expect(failed.status).toBe(503);
		expect(failed.data.form.errors.folderId).toEqual(['busy']);
		expect(await db.select().from(share).where(eq(share.ownerId, owner))).toEqual([]);
	});
});
