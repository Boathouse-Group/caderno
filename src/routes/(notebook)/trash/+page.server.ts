import { error, fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { noteHref } from '#lib/notes/href.ts';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { listTrash, purgeFromTrash, restoreFromTrash } from '#lib/server/notes/history.ts';
import { NoteError } from '#lib/server/notes/scope.ts';
import { requestStamp } from '#lib/server/notes/stamp.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import { trashItemSchema } from '#lib/schemas/settings.ts';
import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
import { appPaths } from '#lib/paths.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	if (!locals.user) redirect(303, appPaths.login);
	depends(NOTEBOOK_DEPENDENCY);
	// After the layout's stamp, so the page never shows less than the stamp says.
	await requestStamp(locals, locals.user.id);
	return { trash: await listTrash(locals.user.id) };
};

async function withItem(request: Request, run: (id: string) => Promise<unknown>) {
	const form = await superValidate(request, zod4(trashItemSchema));
	if (!form.valid) return fail(400, { form });
	try {
		return await run(form.data.id);
	} catch (err) {
		noticeWhenSuspended(err);
		// Another change of the note held its turn too long: nothing changed, try again.
		if (err instanceof NoteError && err.code === 'busy') return fail(503, { busy: true });
		if (err instanceof NoteError && !(err instanceof LimitError)) error(404, 'not_found');
		throw err;
	}
}

export const actions: Actions = {
	restore: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const user = locals.user;
		return withItem(request, async (id) => {
			try {
				const { path } = await restoreFromTrash(user.id, id);
				redirect(303, noteHref(path));
			} catch (err) {
				if (err instanceof LimitError) return fail(403, { limit: err.max });
				throw err;
			}
		});
	},
	purge: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const user = locals.user;
		return withItem(request, async (id) => {
			await purgeFromTrash(user.id, id);
			return { purged: id };
		});
	}
};
