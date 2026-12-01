import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import * as history from '#lib/server/notes/history.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { actions } from './+page.server';

let owner: string;

/** A restore from the trash page, as the signed-in person. */
async function restore(id: string) {
	const request = new Request('http://localhost/trash?/restore', {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams({ id })
	});
	return (await actions.restore({ request, locals: { user: { id: owner } } } as never)) as {
		status: number;
		data: { busy?: boolean };
	};
}

beforeEach(async () => {
	owner = await createUser('Ana');
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('restoring from the trash', () => {
	it('answers a restore whose turn took too long with a busy failure, not a missing note', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Velha.md', 'x');
		await service.deleteNote(site, 'Velha.md');
		const [item] = await history.listTrash(owner);
		vi.spyOn(history, 'restoreFromTrash').mockRejectedValue(
			new NoteError('busy', 'The note is busy')
		);
		const failed = await restore(item.id);
		expect(failed.status).toBe(503);
		expect(failed.data).toEqual({ busy: true });
		vi.restoreAllMocks();
		// Nothing changed: the note is still in the trash, and a second try restores it.
		expect(await history.listTrash(owner)).toHaveLength(1);
		await expect(restore(item.id)).rejects.toMatchObject({ status: 303 });
		expect(await history.listTrash(owner)).toHaveLength(0);
	});
});
