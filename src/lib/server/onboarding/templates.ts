import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import { writeNote } from '#lib/server/notes/service.ts';
import { markTemplateUsed } from './milestones';

const files = import.meta.glob<string>('./templates/*/*/**/*.md', {
	query: '?raw',
	import: 'default',
	eager: true
});

export const TEMPLATES = ['personal-project', 'llm-wiki'] as const;
export type TemplateName = (typeof TEMPLATES)[number];

/** The notes of a starter vault in one language: `{ path, content }`. */
export function templateNotes(
	name: TemplateName,
	locale: string
): { path: string; content: string }[] {
	const lang = locale === 'pt-pt' ? 'pt-pt' : 'en';
	const prefix = `./templates/${name}/${lang}/`;
	return Object.entries(files)
		.filter(([file]) => file.startsWith(prefix))
		.map(([file, content]) => ({ path: file.slice(prefix.length), content }))
		.sort((a, b) => a.path.localeCompare(b.path));
}

/**
 * Adds a starter vault to the person's notebook. Its notes never count toward the note
 * limit, and notes that already exist are left as they are. The storage cap stops it,
 * keeping what was added. Returns the paths created.
 */
export async function applyTemplate(
	userId: string,
	name: TemplateName,
	locale: string
): Promise<{ created: string[]; storageFull: boolean }> {
	const created: string[] = [];
	let storageFull = false;
	for (const n of templateNotes(name, locale)) {
		try {
			await writeNote(siteScope(userId), n.path, n.content, { expectedVersion: 0, template: true });
			created.push(n.path);
		} catch (err) {
			if (err instanceof NoteError && err.code === 'storage_full') {
				storageFull = true;
				break;
			}
			if (!(err instanceof NoteError && err.code === 'conflict')) throw err;
		}
	}
	// Refused before its first note, the starter vault is still on offer.
	if (!storageFull || created.length > 0) await markTemplateUsed(userId, name);
	return { created, storageFull };
}
