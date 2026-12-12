import { eq } from 'drizzle-orm';
import { stringify } from 'devalue';
import { expect, it, vi } from 'vitest';
import { sessionHeaders } from '../../../../tests/helpers/auth';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { createApiToken } from '#lib/server/connections.ts';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { folderIdsByPath, setFolderFlags, writeNote } from '#lib/server/notes/service.ts';
import { load } from './+page.server';

// Better Auth sets its cookies on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

it('sends the page each chosen folder as the person sees it', async () => {
	const ownerId = await createUser('Ana');
	const userId = await createUser('Rui');
	const [{ email }] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
	const place = 'Quimera/Zarolho/Obra';
	await writeNote(siteScope(ownerId), `${place}/a.md`, 'a');
	await writeNote(siteScope(userId), 'Casa/b.md', 'b');
	const [folderId] = await folderIdsByPath(ownerId, [place]);
	const [own] = await folderIdsByPath(userId, ['Casa']);
	await shareAccepted({ ownerId, folderId, email, access: 'read' });
	await createApiToken({ userId, name: 'x', access: 'read', folderIds: [folderId, own] });

	const headers = await sessionHeaders(userId);
	const page = async () => {
		const request = new Request('http://localhost/settings/connections', { headers });
		const locals = { user: { id: userId, email }, session: { createdAt: new Date() } };
		const data = (await load({ request, locals } as never)) as {
			connections: { folders: (string | null)[] | null }[];
		};
		expect(stringify(data)).not.toMatch(/quimera|zarolho/i);
		return data.connections.map((c) => c.folders);
	};
	expect(await page()).toEqual([['@Obra', 'Casa']]);
	await setFolderFlags(ownerId, place, { isPrivate: true });
	expect(await page()).toEqual([['Casa', null]]);
});
