/**
 * The loading state of a note (wiki/features/notes-and-folders.md, "Loading state"). A note that
 * is ready within the delay never shows it, so fast notes do not flash.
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

/**
 * Whether the column is waiting for a note: a navigation to a page that renders one is on its way
 * (`target` is its route) and its page is not yet about to be put in place (`arrived`, set by
 * SvelteKit's `onNavigate`). That callback runs before the page is applied and before SvelteKit
 * restores the scroll and the focus, so the column shows the page then and not when the
 * navigation ends. This holds for a navigation to the address already on screen too.
 */
export function waitsForNote(target: string | null | undefined, arrived: boolean): boolean {
	return rendersNote(target) && !arrived;
}
