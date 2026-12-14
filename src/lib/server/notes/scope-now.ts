import type { db } from '#lib/server/db/index.ts';
import { assertNotSuspended } from '#lib/server/admin/suspension.ts';
import { connectionScope } from '#lib/server/connections.ts';
import {
	mountPath,
	mountsForScope,
	noSharedFolder,
	scopeInMount
} from '#lib/server/sharing/sharing.ts';
import { NoteError, personOf, type Scope } from './scope';

type Q = Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db;

/**
 * The scope of the same caller as the database has it now. It reads whether the account is
 * suspended, the connection, and for a mount the share or the team membership with its folder. A
 * connection or a share that is read-only now then gives `read_only`, and a folder the caller
 * lost gives `not_found`. It throws when the account is suspended, and when the connection or the
 * mount is gone. It locks no row, so a change calls it after the last lock it waits for.
 */
export async function scopeNow(q: Q, scope: Scope): Promise<Scope> {
	if (scope.through) {
		const { mount } = scope.through;
		const caller = await scopeNow(q, scope.through.caller);
		const now = (await mountsForScope(caller, q)).find(
			(m) => m.kind === mount.kind && m.shareId === mount.shareId
		);
		if (!now) throw noSharedFolder(mountPath(caller, mount, mount.folderPath));
		// The paths of the change start with the folder's old path. When the folder has another name
		// now, they are outside this scope, whatever folder is there.
		return scopeInMount(caller, now);
	}
	const now = scope.connectionId === null ? scope : await connectionScope(scope.connectionId, q);
	if (!now) throw new NoteError('forbidden', 'This connection was revoked or does not exist');
	await assertNotSuspended(personOf(now), q);
	return now;
}
