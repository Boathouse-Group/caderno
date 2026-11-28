/**
 * The animation between pages of the app (wiki/features/design-system.md, "Page transitions").
 * The root layout starts a view transition in `onNavigate` and marks `<html>` with
 * `data-page-transition`, whose value says what moves:
 *
 * - `section`: the main section changes (Home of the site, the notebook, the settings). The whole
 *   content area (`#main`) fades out and the new one rises into place, and the header's marker
 *   slides to the new section.
 * - `inner`: another page of the same section (a note or folder from the sidebar, another tab
 *   of the settings). Only the area marked `data-page-transition-inner` rises into place, with
 *   no fade of the old one.
 *
 * Any other navigation swaps at once, as without the animation.
 */
export type PageTransition = 'section' | 'inner';

/** One end of a navigation, as SvelteKit's `onNavigate` gives it. */
export interface TransitionEnd {
	route: { id: string | null };
	url: URL;
}

type Section = 'home' | 'notebook' | 'settings';

function sectionOf(routeId: string | null): Section | null {
	if (routeId === '/') return 'home';
	if (routeId?.startsWith('/(notebook)/')) return 'notebook';
	if (routeId === '/settings' || routeId?.startsWith('/settings/')) return 'settings';
	return null;
}

/** The transition between two pages, or null for an immediate swap. */
export function pageTransition(
	from: TransitionEnd | null,
	to: TransitionEnd | null
): PageTransition | null {
	// The first load, and a change of the query or the hash only (a search, a version, a
	// shallow route), keep the page where it is.
	if (!from || !to || from.url.pathname === to.url.pathname) return null;
	const before = sectionOf(from.route.id);
	const after = sectionOf(to.route.id);
	if (!before || !after) return null;
	if (before !== after) return 'section';
	return before === 'home' ? null : 'inner';
}
