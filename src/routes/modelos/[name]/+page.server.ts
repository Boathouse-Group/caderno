import { error } from '@sveltejs/kit';
import { getLocale } from '#lib/paraglide/runtime.js';
import { TEMPLATES, templateNotes, type TemplateName } from '#lib/server/onboarding/templates.ts';
import type { PageServerLoad } from './$types';

const isTemplate = (name: string): name is TemplateName =>
	(TEMPLATES as readonly string[]).includes(name);

/** The note that opens a template: `index.md`, or the note named after its top folder. */
function indexNote(notes: { path: string; content: string }[]) {
	return (
		notes.find((n) => {
			const parts = n.path.replace(/\.md$/, '').split('/');
			return parts.length === 2 && (parts[1] === 'index' || parts[1] === parts[0]);
		}) ?? notes[0]
	);
}

/** A public page per starter template: what it contains and a preview of its first note. */
export const load: PageServerLoad = ({ params }) => {
	if (!isTemplate(params.name)) error(404, 'not_found');
	const notes = templateNotes(params.name, getLocale());
	const index = indexNote(notes);
	return {
		name: params.name,
		paths: notes.map((n) => n.path.replace(/\.md$/, '')),
		preview: index ? { path: index.path.replace(/\.md$/, ''), content: index.content } : null
	};
};
