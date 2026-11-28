import { redirect } from '@sveltejs/kit';
import { siteScope } from '#lib/server/notes/scope.ts';
import { creatableFolders } from '#lib/server/notes/site.ts';
import { listFolders, listNotes } from '#lib/server/notes/workspace.ts';
import { SIDEBAR_COOKIE, sidebarState } from '#lib/notes/sidebar.ts';
import { appPaths } from '#lib/paths.ts';
import type { LayoutServerLoad } from './$types';

/** The notebook view: notes, folders, search, the recycle bin and shared folders, with the sidebar. */
export const load: LayoutServerLoad = async ({ locals, cookies }) => {
	if (!locals.user) redirect(303, appPaths.login);
	const scope = siteScope(locals.user.id);
	const [folders, notes] = await Promise.all([
		listFolders(scope),
		listNotes(scope, { limit: 500 })
	]);
	return {
		folders: folders.map(({ path, isPrivate, isProtected, shared }) => ({
			path,
			isPrivate,
			isProtected,
			kind: shared?.kind ?? null
		})),
		notes: notes.map(({ path, updatedAt }) => ({ path, updatedAt })),
		/** Folders where new notes and folders can go, besides the top of the notebook. */
		targets: creatableFolders(folders),
		/** The sidebar as the browser last left it, or null when it has no choice stored. */
		sidebar: sidebarState(cookies.get(SIDEBAR_COOKIE))
	};
};
