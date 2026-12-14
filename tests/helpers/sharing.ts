import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { folderIdsByPath, writeNote } from '#lib/server/notes/service.ts';
import { acceptShare, createShare, type NewShare } from '#lib/server/sharing/sharing.ts';
import { createUser } from './users';

/** Shares a folder and, when the address has an account, accepts it as the recipient would. */
export async function shareAccepted(input: NewShare): ReturnType<typeof createShare> {
	const created = await createShare(input);
	if (created.share.granteeId) {
		const { mount: mountName } = await acceptShare(created.share.granteeId, created.share.id);
		return {
			...created,
			share: { ...created.share, status: 'accepted', mountName }
		};
	}
	return created;
}

/** A new person shares a folder with one note with `granteeId`, who accepts it. */
export async function folderSharedWith(
	granteeId: string,
	path: string
): Promise<{ ownerId: string; shareId: string }> {
	const ownerId = await createUser('Ana');
	await writeNote(siteScope(ownerId), `${path}/Plano.md`, 'x');
	const [folderId] = await folderIdsByPath(ownerId, [path]);
	const [{ email }] = await db
		.select({ email: user.email })
		.from(user)
		.where(eq(user.id, granteeId));
	const { share } = await shareAccepted({ ownerId, folderId, email, access: 'write' });
	return { ownerId, shareId: share.id };
}
