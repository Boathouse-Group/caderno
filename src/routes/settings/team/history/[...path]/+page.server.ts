import { error, fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { textRender } from '#lib/server/notes/note-html.ts';
import { noteHref } from '#lib/notes/href.ts';
import { NOTE_SIZE_COOKIE, noteSize } from '#lib/notes/note-size.ts';
import { NoteError } from '#lib/server/notes/scope.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import {
	getTeamNoteVersion,
	listTeamNoteVersions,
	restoreTeamNoteVersion,
	teamFor,
	TeamError
} from '#lib/server/teams/teams.ts';
import { versionSchema } from '#lib/schemas/settings.ts';
import { appPaths } from '#lib/paths.ts';
import type { Actions, PageServerLoad } from './$types';

/** The versions of a team note are for admins; anyone else gets the same answer as for a missing page. */
function refused(err: unknown): never {
	if (err instanceof TeamError && err.code === 'forbidden') error(403, 'forbidden');
	if (err instanceof NoteError || err instanceof TeamError) error(404, 'not_found');
	throw err;
}

export const load: PageServerLoad = async ({ params, locals, url, cookies }) => {
	if (!locals.user) redirect(303, appPaths.login);
	const me = locals.user.id;
	try {
		const team = await teamFor(me);
		if (!team) error(403, 'forbidden');
		const { path, versions } = await listTeamNoteVersions(me, params.path);
		const requested = Number(url.searchParams.get('v') ?? versions[0]?.version);
		const shown = await getTeamNoteVersion(me, params.path, requested);
		return {
			path,
			notePath: `${team.path}/${path}`,
			title: shown.title,
			versions,
			current: versions[0]?.version ?? 0,
			ended: team.state === 'ended',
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
		refused(err);
	}
};

export const actions: Actions = {
	restore: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(versionSchema));
		if (!form.valid) return fail(400, { form });
		const me = locals.user.id;
		try {
			await restoreTeamNoteVersion(me, params.path, form.data.version);
		} catch (err) {
			noticeWhenSuspended(err);
			if (err instanceof TeamError && err.code === 'ended')
				return fail(409, { teamError: 'ended' });
			if (err instanceof LimitError) return fail(403, { teamError: 'limit' });
			if (err instanceof NoteError && err.code === 'too_large')
				return fail(413, { teamError: 'too_large' });
			if (err instanceof NoteError && err.code === 'storage_full')
				return fail(403, { teamError: 'storage_full' });
			if (err instanceof NoteError && err.code === 'busy') return fail(503, { teamError: 'busy' });
			refused(err);
		}
		const team = await teamFor(me);
		if (!team) error(403, 'forbidden');
		redirect(303, noteHref(`${team.path}/${params.path}`));
	}
};
