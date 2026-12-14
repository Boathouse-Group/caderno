import { error } from '@sveltejs/kit';
import { otherFolderChanges } from '#lib/server/notes/folder-changes.ts';
import { activitySince, listActivity } from '#lib/server/notes/history.ts';
import type { FolderRef } from '#lib/notes/shared-folder.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { sharedFolder } from '#lib/server/notes/site.ts';
import { listFolders } from '#lib/server/notes/workspace.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const activity = await listActivity(locals.user.id);
	const folderChanges = await otherFolderChanges(locals.user.id, activitySince());
	// Access changes keep folder ids; the person sees their own names for them, as on the site.
	const ids = new Set(
		activity.flatMap((c) => c.changes.flatMap((ch) => [...ch.foldersAdded, ...ch.foldersRemoved]))
	);
	const folders: Record<string, FolderRef> = {};
	if (ids.size > 0) {
		for (const f of await listFolders(siteScope(locals.user.id))) {
			if (ids.has(f.id)) folders[f.id] = { path: f.path, shared: sharedFolder(f) };
		}
	}
	return { activity, folderChanges, folders };
};
