import { PUBLIC_APP_NAME } from '$app/env/public';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import { writeNote } from '#lib/server/notes/service.ts';
import { markDemoCreated } from './milestones';

const files = import.meta.glob<string>('./demo/*/**/*.md', {
	query: '?raw',
	import: 'default',
	eager: true
});

/** The folder's name, the same in every language. */
export const DEMO_FOLDER = 'Demo';

/** The note that opens the folder, by language. */
export const DEMO_WELCOME: Record<'en' | 'pt-pt', string> = {
	en: 'Demo/Welcome.md',
	'pt-pt': 'Demo/Boas-vindas.md'
};

const lang = (locale: string): 'en' | 'pt-pt' => (locale === 'pt-pt' ? 'pt-pt' : 'en');

/**
 * The Demo folder's notes in one language, with the brand from the configuration. In the order
 * they are written: the MOC and the welcome note last, so they lead the recent notes.
 */
export function demoNotes(locale: string): { path: string; content: string }[] {
	const l = lang(locale);
	const prefix = `./demo/${l}/`;
	const last = [`${DEMO_FOLDER}/${DEMO_FOLDER}.md`, DEMO_WELCOME[l]];
	const rank = (path: string) => last.indexOf(path);
	return Object.entries(files)
		.filter(([file]) => file.startsWith(prefix))
		.map(([file, content]) => ({
			path: file.slice(prefix.length),
			content: content.replaceAll('{{app}}', () => PUBLIC_APP_NAME)
		}))
		.sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path));
}

/**
 * Writes the Demo folder of a new account, once: a second call, even after the person deleted
 * the folder, writes nothing. Its notes never count toward the note limit and are not the
 * person's own for the onboarding. Returns the paths written.
 */
export async function createDemoFolder(userId: string, locale: string): Promise<string[]> {
	if (!(await markDemoCreated(userId))) return [];
	const created: string[] = [];
	for (const n of demoNotes(locale)) {
		try {
			await writeNote(siteScope(userId), n.path, n.content, { expectedVersion: 0, demo: true });
			created.push(n.path);
		} catch (err) {
			if (err instanceof NoteError && err.code === 'storage_full') break;
			if (!(err instanceof NoteError && err.code === 'conflict')) throw err;
		}
	}
	return created;
}
