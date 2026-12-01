import { error, redirect } from '@sveltejs/kit';
import { noteLogId, renderInWorker } from '#lib/server/render/note-render.ts';
import { NOTE_SIZE_COOKIE, noteSize } from '#lib/notes/note-size.ts';
import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
import { appPaths } from '#lib/paths.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { baseSkills, skillsFolder } from '#lib/server/skills/skills.ts';
import type { PageServerLoad } from './$types';

/**
 * A built-in skill, read only, in the root Skills folder: the shipped text, never a note.
 * "Edit" opens it in the editor; a person with a copy reads the default here to compare.
 */
export const load: PageServerLoad = async ({ params, locals, url, cookies, depends }) => {
	if (!locals.user) redirect(303, appPaths.login);
	// A copy written or sent back elsewhere shows at the view's next check.
	depends(NOTEBOOK_DEPENDENCY);
	const skill = baseSkills.find((s) => s.name === params.name);
	if (!skill) error(404, 'not_found');
	const { copies } = await skillsFolder(siteScope(locals.user.id));
	const copy = copies.find((c) => c.name === skill.name);
	return {
		name: skill.name,
		description: skill.description,
		html: await renderInWorker(skill.body, {
			logId: noteLogId(`skill:${skill.name}`),
			owner: locals.user.id
		}),
		/** The person's copy, which the assistants get instead of this text. */
		copyPath: copy?.path ?? null,
		/** Set by "Back to the default" on the copy, which brings the person here. */
		reset: url.searchParams.has('reset'),
		/** The size of a note's text as this browser last left it: a skill reads like a note. */
		noteSize: noteSize(cookies.get(NOTE_SIZE_COOKIE))
	};
};
