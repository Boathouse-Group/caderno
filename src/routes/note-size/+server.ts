import { redirect } from '@sveltejs/kit';
import { appPaths } from '#lib/paths.ts';
import {
	NOTE_SIZE_COOKIE,
	noteSize,
	noteSizeCookieOptions,
	noteSizeStep,
	stepNoteSize
} from '#lib/notes/note-size.ts';
import { backTo } from '#lib/notes/sidebar.ts';
import type { RequestHandler } from './$types';

/**
 * The note's text size buttons before or without scripts: a form post that takes one step from
 * the size in the cookie, keeps the new size there and goes back to the note. With scripts the
 * page changes it in place.
 */
export const POST: RequestHandler = async ({ request, cookies, url }) => {
	const form = await request.formData();
	const step = noteSizeStep(form.get('step'));
	if (step) {
		const size = stepNoteSize(noteSize(cookies.get(NOTE_SIZE_COOKIE)), step);
		cookies.set(NOTE_SIZE_COOKIE, String(size), noteSizeCookieOptions);
	}
	redirect(303, backTo(form.get('back'), url, appPaths.notes));
};
