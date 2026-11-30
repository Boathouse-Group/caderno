import { resolve } from '$app/paths';

/** A note path as a route parameter. Each segment is encoded, so `#`, `?` and spaces stay intact. */
export function encodeNotePath(path: string): string {
	return path.split('/').map(encodeURIComponent).join('/');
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
