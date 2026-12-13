import { error, fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { textRender } from '#lib/server/notes/note-html.ts';
import { noteHref } from '#lib/notes/href.ts';
import { NOTE_SIZE_COOKIE, noteSize } from '#lib/notes/note-size.ts';
import { getVersion, listVersions, restoreVersion } from '#lib/server/notes/history.ts';
import { NoteError } from '#lib/server/notes/scope.ts';
import { versionSchema } from '#lib/schemas/settings.ts';
import { appPaths } from '#lib/paths.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals, url, cookies }) => {
	if (!locals.user) redirect(303, appPaths.login);
	try {
		const versions = await listVersions(locals.user.id, params.path);
		const requested = Number(url.searchParams.get('v') ?? versions[0]?.version);
		const shown = await getVersion(locals.user.id, params.path, requested);
		return {
			path: versions[0]?.path ?? params.path,
			title: shown.title,
			versions,
			current: versions[0]?.version ?? 0,
			shown: {
				version: shown.version,
				createdAt: shown.createdAt,
				/** The version's markdown, which the browser renders with its title (decision 0151). */
				content: shown.content,
				render: textRender()
			},
			/** A version reads at the size this browser chose for notes. */
			noteSize: noteSize(cookies.get(NOTE_SIZE_COOKIE))
		};
	} catch (err) {
		if (err instanceof NoteError) error(404, 'not_found');
		throw err;
	}
};

export const actions: Actions = {
	restore: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(versionSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await restoreVersion(locals.user.id, params.path, form.data.version);
		} catch (err) {
			noticeWhenSuspended(err);
			// A version saved before the note cap existed can be larger than a note may be now.
			if (err instanceof NoteError && err.code === 'too_large') {
				return fail(413, { form, tooLarge: true });
			}
			if (err instanceof NoteError && err.code === 'storage_full') {
				return fail(403, { form, storageFull: true });
			}
			if (err instanceof NoteError && err.code === 'busy') {
				return fail(503, { form, busy: true });
			}
			throw err;
		}
		redirect(303, noteHref(params.path));
	}
};
