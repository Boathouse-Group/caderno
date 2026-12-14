import { redirect } from '@sveltejs/kit';
import { ORDER_TIME, treeOrder } from '#lib/server/notes/order.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { creatableChoices, sharedFolder } from '#lib/server/notes/site.ts';
import { requestStamp } from '#lib/server/notes/stamp.ts';
import { skillsFolder } from '#lib/server/skills/skills.ts';
import { listFolders, listNotePaths } from '#lib/server/notes/workspace.ts';
import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
import {
	SIDEBAR_COOKIE,
	SIDEBAR_WIDTH_COOKIE,
	sidebarState,
	sidebarWidth
} from '#lib/notes/sidebar.ts';
import { appPaths } from '#lib/paths.ts';
import type { LayoutServerLoad } from './$types';

/** The notebook view: notes, folders, search, the recycle bin and shared folders, with the sidebar. */
export const load: LayoutServerLoad = async ({ locals, cookies, depends }) => {
	if (!locals.user) redirect(303, appPaths.login);
	depends(NOTEBOOK_DEPENDENCY);
	const scope = siteScope(locals.user.id);
	// Taken before the lists: a change between the two shows at the next check.
	const stamp = await requestStamp(locals, locals.user.id);
	const [folders, { order, folderPosition, notes }, skills] = await Promise.all([
		listFolders(scope),
		treeOrder(locals.user.id).then(async (saved) => ({
			...saved,
			notes: await listNotePaths(scope, { time: ORDER_TIME[saved.order] })
		})),
		skillsFolder(scope)
	]);
	return {
		folders: folders.map((folder) => ({
			path: folder.path,
			isPrivate: folder.isPrivate,
			isProtected: folder.isProtected,
			/** Whose it is, when it is in a shared folder or the team space. */
			shared: sharedFolder(folder)
		})),
		/** The order of the tree and where its folders go, saved on the account. */
		order,
		folderPosition,
		/** Every note, with what the tree uses: its path and, only in an order by time, that time. */
		notes: notes.map(({ path, time }) => (time ? { path, time: time.getTime() } : { path })),
		/** The built-in skills the tree shows in the root Skills folder: those without a copy. */
		builtInSkills: skills.builtIn.map((s) => s.name),
		/** Folders where new notes and folders can go, besides the top of the notebook. */
		targets: creatableChoices(folders),
		/** The sidebar as the browser last left it, or null when it has no choice stored. */
		sidebar: sidebarState(cookies.get(SIDEBAR_COOKIE)),
		/** Its width, the same way. */
		sidebarWidth: sidebarWidth(cookies.get(SIDEBAR_WIDTH_COOKIE)),
		/** What the person could see when this loaded: the page's checks compare against it. */
		stamp
	};
};
