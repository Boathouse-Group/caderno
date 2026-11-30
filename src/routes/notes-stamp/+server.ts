import { error, json } from '@sveltejs/kit';
import type { NotebookStamp } from '#lib/notes/refresh.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { notebookStamp } from '#lib/server/notes/stamp.ts';
import { noteVersionAt } from '#lib/server/notes/workspace.ts';
import type { RequestHandler } from './$types';

/**
 * The notes view's cheap check: the stamp of what the person can see, and with `?note=` the id
 * and version of the note at the open note's path. The page reloads its data only when these
 * change.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const path = url.searchParams.get('note');
	const [stamp, at] = await Promise.all([
		notebookStamp(locals.user.id),
		path ? noteVersionAt(siteScope(locals.user.id), path) : undefined
	]);
	const body: NotebookStamp = at === undefined ? { stamp } : { stamp, note: { at } };
	return json(body, { headers: { 'cache-control': 'no-store' } });
};
