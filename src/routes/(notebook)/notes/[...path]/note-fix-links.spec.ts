import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../../tests/helpers/users';
import { shareAccepted } from '../../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { actions } from './+page.server';

let owner: string;

const agentOf = (userId: string, over: Partial<Scope> = {}): Scope => ({
	userId,
	connectionId: null,
	canWrite: true,
	folderPaths: null,
	agent: true,
	...over
});

/** "Fix the links" posted from the note page, as the signed-in person. */
async function fixLinks(userId: string, path: string) {
	const request = new Request(`http://localhost/notes/${encodeURI(path)}?/fixLinks`, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams()
	});
	const event = { request, params: { path }, locals: { user: { id: userId } } };
	return (await actions.fixLinks(event as never)) as Record<string, unknown>;
}

beforeEach(async () => {
	owner = await createUser('Ana');
	const site = siteScope(owner);
	await service.writeNote(site, 'Projetos/Plano.md', 'o plano');
	await service.writeNote(site, 'Pessoal/Ref.md', '[[Plano.md]]');
	await service.writeNote(site, 'Pessoal/Nada.md', '[[Nada]]');
	await service.moveNote(
		agentOf(owner, { folderPaths: ['Projetos'], sharedFolderIds: [] }),
		'Projetos/Plano.md',
		'Projetos/Meta.md'
	);
});

describe('fixing links from the note page', () => {
	it('says the links were fixed only when a link changed', async () => {
		expect(await fixLinks(owner, 'Pessoal/Ref.md')).toEqual({ linksFixed: true });
		expect((await service.readNote(siteScope(owner), 'Pessoal/Ref.md')).content).toBe(
			'[[Meta.md]]'
		);
		expect(await fixLinks(owner, 'Pessoal/Ref.md')).toEqual({ linksFixed: false });
		expect(await fixLinks(owner, 'Pessoal/Nada.md')).toEqual({ linksFixed: false });
	});

	it('refuses a note of a share', async () => {
		const friend = await createUser('Rui');
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, friend));
		await service.writeNote(siteScope(owner), 'Partilha/Ref.md', '[[Projetos/Plano]]');
		const [folderId] = await service.folderIdsByPath(owner, ['Partilha']);
		await shareAccepted({ ownerId: owner, folderId, email, access: 'write' });

		expect(await fixLinks(friend, '@Partilha/Ref.md')).toMatchObject({
			status: 400,
			data: { fixLinksError: { code: 'access' } }
		});
		expect((await service.readNote(siteScope(owner), 'Partilha/Ref.md')).content).toBe(
			'[[Projetos/Plano]]'
		);
	});
});
