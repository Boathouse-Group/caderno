import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { APP_ICON_DIR } from '$app/env/private';
import { ICON_TYPES, isIconName, type IconName } from '#lib/icons.ts';

// The default icons are bundled into the server, so the image needs no files beside the build.
const binary = import.meta.glob<string>('../assets/icons/*.{png,ico}', {
	query: '?inline',
	import: 'default',
	eager: true
});
const text = import.meta.glob<string>('../assets/icons/*.svg', {
	query: '?raw',
	import: 'default',
	eager: true
});

function bundled(name: IconName): Uint8Array<ArrayBuffer> | undefined {
	const key = `../assets/icons/${name}`;
	if (key in text) return new TextEncoder().encode(text[key]);
	const url = binary[key];
	return url ? new Uint8Array(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')) : undefined;
}

/**
 * One day: the files are not fingerprinted, and a favicon is fetched by crawlers and browsers
 * on their own schedule.
 */
const CACHE_CONTROL = 'public, max-age=86400';

/**
 * An icon file as a response: the one in `dir` (APP_ICON_DIR) when set, else the bundled
 * Caderno icon. Null for a name that is not an icon, or a file that is gone since the start.
 */
export async function iconResponse(
	name: string,
	dir: string | undefined = APP_ICON_DIR
): Promise<Response | null> {
	if (!isIconName(name)) return null;
	let body: Uint8Array<ArrayBuffer> | undefined;
	if (dir) {
		body = await readFile(path.join(dir, name)).then(
			(file) => new Uint8Array(file),
			() => undefined
		);
	} else {
		body = bundled(name);
	}
	if (!body) return null;
	return new Response(body, {
		headers: { 'content-type': ICON_TYPES[name], 'cache-control': CACHE_CONTROL }
	});
}
