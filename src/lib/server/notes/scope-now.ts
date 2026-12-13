import type { db } from '#lib/server/db/index.ts';
import { connectionScope } from '#lib/server/connections.ts';
import { mountsForScope, noSharedFolder, scopeInMount } from '#lib/server/sharing/sharing.ts';
import { NoteError, type Scope } from './scope';

type Q = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * The scope of the same caller as the database has it now. It reads again the connection, and for
 * a mount the share or the team membership with its folder. A connection or a share that is
 * read-only now then gives `read_only`, and a folder the caller lost gives `not_found`. It throws
 * when the connection or the mount is gone. It locks no row.
 */
export async function scopeNow(q: Q, scope: Scope): Promise<Scope> {
	if (scope.through) {
		const { mount } = scope.through;
		const caller = await scopeNow(q, scope.through.caller);
		const now = (await mountsForScope(caller, q)).find(
			(m) => m.kind === mount.kind && m.shareId === mount.shareId
		);
		if (!now) throw noSharedFolder(mount.mount);
		// The paths of the change start with the folder's old path. When the folder has another name
		// now, they are outside this scope, whatever folder is there.
		return scopeInMount(caller, now);
	}
	if (scope.connectionId === null) return scope;
	const now = await connectionScope(scope.connectionId, q);
	if (!now) throw new NoteError('forbidden', 'This connection was revoked or does not exist');
	return now;
}
