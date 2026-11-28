import { error, fail, redirect } from '@sveltejs/kit';
import { setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { renderNote } from '#lib/markdown/render.ts';
import { noteHref } from '#lib/notes/href.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import { listFolders, writeNote } from '#lib/server/notes/service.ts';
import { listSkills, SKILLS_FOLDER, skillTemplate } from '#lib/server/skills/skills.ts';
import { newSkillSchema } from '#lib/schemas/settings.ts';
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
		skills: skills.map((s) => ({
			name: s.name,
			description: s.description,
			kind: s.kind,
			folder: s.folder,
			path: s.path,
			html: s.kind === 'base' ? renderNote(s.body, { resolveLink: () => null }) : null
		})),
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
	}
};
