/**
 * The loading state of a note (wiki/features/notes-and-folders.md, "Loading state"). A note that
 * is ready within the delay never shows it, so fast notes do not flash. It covers the note's
 * body only.
 */
export const NOTE_LOADING_DELAY = 300;

/** The pages of the notebook whose load renders a note, so a visit can take a while. */
const RENDERING_ROUTES: ReadonlySet<string> = new Set([
	'/(notebook)/notes/[...path]',
	'/(notebook)/skills/[name]'
]);

/** Whether a navigation to this route waits for a note to render. */
export function rendersNote(routeId: string | null | undefined): boolean {
	return routeId ? RENDERING_ROUTES.has(routeId) : false;
}
