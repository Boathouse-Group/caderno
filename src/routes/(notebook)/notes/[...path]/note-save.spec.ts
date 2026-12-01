import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../../tests/helpers/users';
import { NoteError, siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { actions } from './+page.server';

let owner: string;

const agent = (): Scope => ({
	userId: owner,
	connectionId: null,
	canWrite: true,
	folderPaths: null,
	agent: true
});

/** A save from the note page's edit form, as the signed-in person. */
async function save(path: string, body: Record<string, string>) {
	const request = new Request(`http://localhost/notes/${encodeURI(path)}?/save`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(body)
	});
	const event = { request, params: { path }, locals: { user: { id: owner } } };
	const result = (await actions.save(event as never)) as {
		status?: number;
		form?: { message?: unknown };
		data?: { form?: { message?: unknown } };
	};
	return { status: result.status, message: (result.form ?? result.data?.form)?.message };
}

beforeEach(async () => {
	owner = await createUser('Ana');
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('saving from an edit form', () => {
	it('answers a save whose turn took too long with the busy notice, and stores nothing', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Plano.md', 'o plano');
		vi.spyOn(ws, 'writeNote').mockRejectedValue(new NoteError('busy', 'The note is busy'));
		expect(await save('Plano.md', { content: 'o meu texto', version: '1' })).toEqual({
			status: 503,
			message: { kind: 'busy' }
		});
		vi.restoreAllMocks();
		expect((await service.readNote(site, 'Plano.md')).content).toBe('o plano');
	});

	it('gets the conflict when another note took the path, even at the same version', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Plano.md', 'o plano');
		const open = await ws.readNote(site, 'Plano.md');
		expect(open.version).toBe(1);
		// An assistant moves the note away and writes a new one at the same path.
		await service.moveNote(agent(), 'Plano.md', 'Arquivo/Plano.md');
		await service.writeNote(agent(), 'Plano.md', 'o plano novo');
		const now = await ws.noteVersionAt(site, 'Plano.md');
		expect(now).toMatchObject({ version: 1 });
		expect(now?.id).not.toBe(open.id);

		expect(
			await save('Plano.md', { content: 'o meu texto', version: '1', noteId: open.id })
		).toEqual({ status: 409, message: { kind: 'conflict' } });
		expect((await service.readNote(site, 'Plano.md')).content).toBe('o plano novo');
		expect((await service.readNote(site, 'Arquivo/Plano.md')).content).toBe('o plano');

		// The form of the note now at that path saves.
		expect(
			await save('Plano.md', { content: 'o meu texto', version: '1', noteId: now!.id })
		).toMatchObject({ message: { kind: 'saved' } });
		expect((await service.readNote(site, 'Plano.md')).content).toBe('o meu texto');
	});

	it('gets the conflict for an empty or invalid id, and overwrites nothing', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Plano.md', 'o plano');
		const open = await ws.readNote(site, 'Plano.md');
		await service.moveNote(agent(), 'Plano.md', 'Arquivo/Plano.md');
		await service.writeNote(agent(), 'Plano.md', 'o plano novo');
		expect(await ws.noteVersionAt(site, 'Plano.md')).toMatchObject({ version: open.version });

		for (const noteId of ['', 'not-an-id']) {
			expect(await save('Plano.md', { content: 'o meu texto', version: '1', noteId })).toEqual({
				status: 409,
				message: { kind: 'conflict' }
			});
		}
		expect((await service.readNote(site, 'Plano.md')).content).toBe('o plano novo');
		expect((await service.readNote(site, 'Arquivo/Plano.md')).content).toBe('o plano');
	});

	it('saves a form that carries no id, as before, checking the version only', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Plano.md', 'o plano');

		expect(await save('Plano.md', { content: 'o meu texto', version: '1' })).toMatchObject({
			message: { kind: 'saved' }
		});
		expect((await service.readNote(site, 'Plano.md')).content).toBe('o meu texto');
		expect(await save('Plano.md', { content: 'outro', version: '1' })).toEqual({
			status: 409,
			message: { kind: 'conflict' }
		});
		expect((await service.readNote(site, 'Plano.md')).content).toBe('o meu texto');
	});

	it('answers a save of a note moved or deleted elsewhere with the gone notice, and writes nothing', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Plano.md', 'o plano');
		await service.writeNote(site, 'Obra.md', 'a obra');
		const plan = await ws.readNote(site, 'Plano.md');
		const work = await ws.readNote(site, 'Obra.md');
		await service.moveNote(agent(), 'Plano.md', 'Arquivo/Plano.md');
		await service.deleteNote(agent(), 'Obra.md');

		expect(
			await save('Plano.md', { content: 'o meu texto', version: '1', noteId: plan.id })
		).toEqual({ status: 404, message: { kind: 'gone' } });
		expect(
			await save('Obra.md', { content: 'o meu texto', version: '1', noteId: work.id })
		).toEqual({ status: 404, message: { kind: 'gone' } });
		expect(await ws.noteVersionAt(site, 'Plano.md')).toBeNull();
		expect(await ws.noteVersionAt(site, 'Obra.md')).toBeNull();
		expect((await service.readNote(site, 'Arquivo/Plano.md')).content).toBe('o plano');
	});

	it('leaves assistants’ writes, which carry no id, as they were', async () => {
		await service.writeNote(agent(), 'Plano.md', 'o plano');
		await expect(
			ws.writeNote(agent(), 'Plano.md', 'outro', { expectedVersion: 1 })
		).resolves.toMatchObject({ version: 2 });
		await expect(
			ws.writeNote(agent(), 'Plano.md', 'outro', { expectedVersion: 1 })
		).rejects.toMatchObject({ code: 'conflict' });
	});
});
