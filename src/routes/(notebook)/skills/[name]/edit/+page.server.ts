import { error, fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { builtInSkillHref, noteHref } from '#lib/notes/href.ts';
import { appPaths } from '#lib/paths.ts';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import { writeNote } from '#lib/server/notes/service.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import {
	baseCopyContent,
	baseCopyPath,
	baseSkills,
	listSkills,
	sameAsDefault
} from '#lib/server/skills/skills.ts';
import { baseSkillEditSchema, type BaseSkillSaveMessage } from '#lib/schemas/settings.ts';
import type { Actions, PageServerLoad } from './$types';

function builtIn(name: string) {
	const skill = baseSkills.find((s) => s.name === name);
	if (!skill) error(404, 'not_found');
	return skill;
}

/**
 * A built-in skill's text in the editor, with the `default-version` line its copy will carry.
 * Nothing is written until a save changes it. A person who has a copy opens the copy.
 */
export const load: PageServerLoad = async ({ params, locals }) => {
	if (!locals.user) redirect(303, appPaths.login);
	const skill = builtIn(params.name);
	const copy = (await listSkills(siteScope(locals.user.id))).find(
		(s) => s.replacesBase && s.name === skill.name
	);
	if (copy?.path) redirect(303, noteHref(copy.path));
	const form = await superValidate(
		{ content: baseCopyContent(skill.name) ?? '' },
		zod4(baseSkillEditSchema),
		{ errors: false }
	);
	return { name: skill.name, description: skill.description, form };
};

export const actions: Actions = {
	/**
	 * Writes the person's copy, `Skills/<name>.md`, only when the text differs from the shipped
	 * one; an unchanged text goes back to the built-in skill's page and leaves it in use.
	 * A refusal keeps the text in the editor.
	 */
	save: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const skill = builtIn(params.name);
		const form = await superValidate(request, zod4(baseSkillEditSchema));
		if (!form.valid) return fail(400, { form });
		if (sameAsDefault(skill.name, form.data.content)) redirect(303, builtInSkillHref(skill.name));
		const path = baseCopyPath(skill.name);
		try {
			await writeNote(siteScope(locals.user.id), path, form.data.content, { expectedVersion: 0 });
		} catch (err) {
			noticeWhenSuspended(err);
			if (err instanceof LimitError) {
				return message<BaseSkillSaveMessage>(
					form,
					{ kind: 'limit', max: err.max },
					{ status: 403 }
				);
			}
			if (err instanceof NoteError && err.code === 'storage_full') {
				return message<BaseSkillSaveMessage>(form, { kind: 'storage_full' }, { status: 403 });
			}
			if (err instanceof NoteError && err.code === 'too_large') {
				return message<BaseSkillSaveMessage>(form, { kind: 'too_large' }, { status: 413 });
			}
			if (err instanceof NoteError && err.code === 'busy') {
				return message<BaseSkillSaveMessage>(form, { kind: 'busy' }, { status: 503 });
			}
			// A copy or another note took the path meanwhile.
			if (err instanceof NoteError && err.code === 'conflict') {
				return message<BaseSkillSaveMessage>(form, { kind: 'conflict' }, { status: 409 });
			}
			throw err;
		}
		redirect(303, noteHref(path));
	}
};
