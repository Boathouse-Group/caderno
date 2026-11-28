import { error } from '@sveltejs/kit';
import { siteScope } from '#lib/server/notes/scope.ts';
import { listFolders, listProtectedNotes } from '#lib/server/notes/service.ts';
import type { PageServerLoad } from './$types';

/**
 * Everything the person marked private or protected. The marks change on the folder or the
 * note itself; this page only lists them.
 */
export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const [folders, notes] = await Promise.all([
		listFolders(siteScope(locals.user.id)),
		listProtectedNotes(locals.user.id)
	]);
	return {
		folders: folders
			.filter((f) => f.ownPrivate || f.ownProtected)
			.map(({ path, ownPrivate, ownProtected }) => ({ path, ownPrivate, ownProtected })),
		notes
	};
};
