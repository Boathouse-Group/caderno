import { redirect } from '@sveltejs/kit';
import { siteScope } from '#lib/server/notes/scope.ts';
import { requestStamp } from '#lib/server/notes/stamp.ts';
import { searchNotes } from '#lib/server/notes/workspace.ts';
import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
import { appPaths } from '#lib/paths.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals, depends }) => {
	if (!locals.user) redirect(303, appPaths.login);
	depends(NOTEBOOK_DEPENDENCY);
	const q = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
	if (!q) return { q, hits: null };
	// After the layout's stamp, so the page never shows less than the stamp says.
	await requestStamp(locals, locals.user.id);
	const hits = await searchNotes(siteScope(locals.user.id), q, 50);
	return {
		q,
		// Plain text in parts, the matches marked, so the page never renders HTML.
		hits: hits.map((h) => ({ path: h.path, description: h.description, parts: h.parts }))
	};
};
