import { resolve } from '$app/paths';

/**
 * Names SvelteKit reads at the end of an address as its own requests (the data of a page, the
 * resolution of a route), whatever comes before them.
 */
const KIT_SUFFIX = /(__data\.json|__route\.js)$/;

/**
 * A note path as a route parameter. Each segment is encoded, so `#`, `?`, `%` and spaces stay
 * intact. A segment that ends like one of SvelteKit's own requests gets its underscores encoded
 * too, so a folder named `__data.json` opens its page.
 */
export function encodeNotePath(path: string): string {
	return path
		.split('/')
		.map((segment) =>
			encodeURIComponent(segment).replace(KIT_SUFFIX, (end) => end.replaceAll('_', '%5F'))
		)
		.join('/');
}

/** Link to a folder page. */
export function folderHref(path: string): string {
	return resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(path) });
}

/** Link to a built-in skill's page, read only, in the root Skills folder. */
export function builtInSkillHref(name: string): string {
	return resolve('/(notebook)/skills/[name]', { name });
}

/** Link to a note page. */
export function noteHref(path: string): string {
	return resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(path) });
}
