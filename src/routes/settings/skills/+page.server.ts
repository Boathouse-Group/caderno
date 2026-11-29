import { error, fail, redirect } from '@sveltejs/kit';
import { setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { renderNote } from '#lib/markdown/render.ts';
import { noteHref } from '#lib/notes/href.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import { deleteNote, listFolders, writeNote } from '#lib/server/notes/service.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import {
	baseCopyContent,
	baseCopyPath,
	baseSkills,
	listSkills,
	newerDefault,
	SKILLS_FOLDER,
	skillTemplate
} from '#lib/server/skills/skills.ts';
import { baseSkillSchema, newSkillSchema } from '#lib/schemas/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const scope = siteScope(locals.user.id);
	const [skills, folders] = await Promise.all([listSkills(scope), listFolders(scope)]);
	const form = await superValidate(
		{ title: '', description: '', folder: '' },
		zod4(newSkillSchema),
		{ errors: false }
	);
	return {
		// A copy of a built-in skill is listed with the built-in skills.
		own: skills
			.filter((s) => s.kind !== 'base' && !s.replacesBase)
			.map((s) => ({
				name: s.name,
				description: s.description,
				kind: s.kind,
				folder: s.folder,
				path: s.path
			})),
		base: baseSkills.map((b) => {
			const copy = skills.find((s) => s.replacesBase && s.name === b.name);
			return {
				name: b.name,
				description: b.description,
				html: renderNote(b.body, { resolveLink: () => null }),
				copyPath: copy?.path ?? null,
				newerDefault: copy ? newerDefault(copy, b) : false
			};
		}),
		folders: folders.filter((f) => f.path.split('/').at(-1) !== SKILLS_FOLDER).map((f) => f.path),
		form
	};
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(newSkillSchema));
		if (!form.valid) return fail(400, { form });
		const { title, description, folder } = form.data;
		const path = `${folder ? `${folder}/` : ''}${SKILLS_FOLDER}/${title}.md`;
		try {
			await writeNote(siteScope(locals.user.id), path, skillTemplate(title, description), {
				expectedVersion: 0
			});
		} catch (err) {
			if (
				err instanceof NoteError &&
				(err.code === 'conflict' ||
					err.code === 'invalid_path' ||
					err.code === 'limit' ||
					err.code === 'storage_full')
			) {
				return setError(form, 'title', err.code);
			}
			throw err;
		}
		redirect(303, noteHref(path));
	},

	/**
	 * Edits a built-in skill: creates the person's copy in `Skills/` from the shipped text and
	 * opens it. A copy that exists already is opened as it is.
	 */
	edit: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		// The create form's superForm listens for `form` in action results, so these two
		// actions answer without one.
		const form = await superValidate(request, zod4(baseSkillSchema));
		if (!form.valid) error(400, 'invalid_request');
		const { name } = form.data;
		const content = baseCopyContent(name);
		if (!content) error(404, 'not_found');
		const scope = siteScope(locals.user.id);
		const existing = (await listSkills(scope)).find((s) => s.replacesBase && s.name === name);
		if (existing?.path) redirect(303, noteHref(existing.path));
		const path = baseCopyPath(name);
		try {
			await writeNote(scope, path, content, { expectedVersion: 0 });
		} catch (err) {
			// Another note already holds the path: open it, as the person's copy would be.
			if (err instanceof NoteError && err.code === 'conflict') redirect(303, noteHref(path));
			if (err instanceof LimitError) {
				return fail(403, { editError: { name, code: 'limit' as const, max: err.max } });
			}
			if (err instanceof NoteError && err.code === 'storage_full') {
				return fail(403, { editError: { name, code: 'storage_full' as const, max: 0 } });
			}
			throw err;
		}
		redirect(303, noteHref(path));
	},

	/** Back to the default: the person's copy goes to the recycle bin, where it can be restored. */
	reset: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(baseSkillSchema));
		if (!form.valid) error(400, 'invalid_request');
		const { name } = form.data;
		const scope = siteScope(locals.user.id);
		const copy = (await listSkills(scope)).find((s) => s.replacesBase && s.name === name);
		if (!copy?.path) error(404, 'not_found');
		await deleteNote(scope, copy.path);
		return { reset: name };
	}
};
