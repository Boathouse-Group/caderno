/**
 * How the path of a shared folder or a team space is written in the notebook of the person who
 * sees it (decision 0164), and how such a path is read. No other module writes or reads this form.
 *
 * - At the default place: `@Name/…`. A path of one's own never starts with `@`.
 * - Placed in one of the person's own folders: `Projects/Name/…`. Only the place in the share
 *   record tells it from a path of one's own, so reading one needs the person's mounts.
 *
 * `@Name/…` names the mount wherever it is placed (`fixedMountPath`): the links in the text of
 * shared notes, which a place never changes, keep opening.
 */

const PREFIX = '@';

/** What the path of a mount needs: its name, and the person's own folder that holds it. */
export interface PlacedMount {
	mount: string;
	/** Path of the person's own folder that holds it; null at the default place. */
	place?: string | null;
}

/** How mount names are compared: Unicode NFC, lower case. */
export function mountKey(name: string): string {
	return name.normalize('NFC').toLowerCase();
}

/** The segments of a path as a caller wrote it, before anything checks them. */
function segmentsOf(path: string): string[] {
	return path
		.normalize('NFC')
		.trim()
		.replace(/\\/g, '/')
		.replace(/^\/+|\/+$/g, '')
		.split('/')
		.map((s) => s.trim());
}

/** Whether a first segment is kept for mounts: no folder or note of one's own has it. */
export function isMountSegment(segment: string): boolean {
	return segment.startsWith(PREFIX);
}

/** Whether a path has the fixed form, `@Name/…`, whichever mounts the person has. */
export function isFixedMountPath(path: string): boolean {
	return isMountSegment(segmentsOf(path)[0]);
}

/** Whether a path can lead to a mount at all. False answers without reading the mounts. */
export function canBeMounted(path: string): boolean {
	const segments = segmentsOf(path);
	return segments.length > 1 || isMountSegment(segments[0]);
}

const below = (root: string, inside: string) => (inside ? `${root}/${inside}` : root);

/** The path that always names a mount, wherever it is placed. */
export function fixedMountPath(mount: string, inside = ''): string {
	return below(`${PREFIX}${mount}`, inside);
}

/** The path of a mount, or of `inside` it, as the person sees it. */
export function shownMountPath(m: PlacedMount, inside = ''): string {
	return m.place ? below(`${m.place}/${m.mount}`, inside) : fixedMountPath(m.mount, inside);
}

/**
 * The mount a path leads to, with the path inside it, or null. The names of mounts are compared
 * by `mountKey`, and the folder that holds one exactly, as folders are. `anyCase` compares that
 * folder by `mountKey` too, as a wikilink does.
 */
export function mountAt<M extends PlacedMount>(
	mounts: readonly M[],
	path: string,
	{ anyCase = false } = {}
): { mount: M; inside: string } | null {
	const segments = segmentsOf(path);
	const named = (name: string) => mounts.find((m) => mountKey(m.mount) === mountKey(name));
	if (isMountSegment(segments[0])) {
		const mount = named(segments[0].slice(PREFIX.length).trim());
		return mount ? { mount, inside: segments.slice(1).join('/') } : null;
	}
	const same = anyCase
		? (a: string, b: string) => mountKey(a) === mountKey(b)
		: (a: string, b: string) => a === b;
	for (const mount of mounts) {
		if (!mount.place) continue;
		const depth = mount.place.split('/').length;
		if (segments.length <= depth || mountKey(segments[depth]) !== mountKey(mount.mount)) continue;
		if (!same(segments.slice(0, depth).join('/'), mount.place)) continue;
		return { mount, inside: segments.slice(depth + 1).join('/') };
	}
	return null;
}

/** The mounts placed in a folder of one's own, at any depth. */
export function mountsWithin<M extends PlacedMount>(mounts: readonly M[], folder: string): M[] {
	const path = segmentsOf(folder).join('/');
	return mounts.filter(
		(m) => m.place && (path === '' || m.place === path || m.place.startsWith(`${path}/`))
	);
}

/** The name a path in the fixed form gives its mount, as an error shows it. */
export function fixedMountRoot(path: string): string {
	return fixedMountPath(segmentsOf(path)[0].slice(PREFIX.length).trim());
}

/** A folder's own name: "Obra" for "Projects/Obra", "Team" for the mount "@Team". */
export function folderName(path: string): string {
	const segments = path.split('/');
	const last = segments[segments.length - 1];
	return segments.length === 1 && isMountSegment(last) ? last.slice(PREFIX.length) : last;
}
