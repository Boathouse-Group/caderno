import { error, json } from '@sveltejs/kit';
import type { NotebookStamp } from '#lib/notes/refresh.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { notebookStamp } from '#lib/server/notes/stamp.ts';
import { noteVersionAt } from '#lib/server/notes/workspace.ts';
import type { RequestHandler } from './$types';

/**
 * The notes view's cheap check: the stamp of what the person can see, and with `?note=` the
 * open note's current version. The page reloads its data only when these change.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const path = url.searchParams.get('note');
	const [stamp, version] = await Promise.all([
		notebookStamp(locals.user.id),
		path ? noteVersionAt(siteScope(locals.user.id), path) : undefined
	]);
	const body: NotebookStamp = version === undefined ? { stamp } : { stamp, note: { version } };
	return json(body, { headers: { 'cache-control': 'no-store' } });
};
