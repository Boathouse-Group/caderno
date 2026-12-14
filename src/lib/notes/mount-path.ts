/**
 * How the path of a shared folder or a team space is written in the notebook of the person who
 * sees it (decision 0164), and how such a path is read. No other module writes or reads this form.
 *
 * - At the default place: `@Name/…`. A path of one's own never starts with `@`.
 * - Placed in one of the person's own folders: `Projects/Name/…`. Only the place in the share
 *   record tells it from a path of one's own, so reading one needs the person's mounts.
 *
 * Two functions write a path, one for each reader. Links and assistants always get `@Name/…`
 * (`fixedMountPath`), which names the mount wherever it is placed. The person gets the path at its
 * place on the site (`siteMountPath`). `mountPath` in the sharing module chooses by the scope.
 * Every reader can use both forms, also with a name the mount had before (`OldName`).
 */

const PREFIX = '@';

/** A name a mount had before, in the fixed form (`place` null) or in the folder that holds it. */
export interface OldName {
	name: string;
	place: string | null;
}

/** What the path of a mount needs: its name, and the person's own folder that holds it. */
export interface PlacedMount {
	mount: string;
	/** Path of the person's own folder that holds it; null at the default place. */
	place?: string | null;
	/** Earlier names that still lead to it. Nothing else of the person's has one of these paths. */
	old?: readonly OldName[];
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

/** The path of a mount, or of `inside` it, for links and assistants: the same at every place. */
export function fixedMountPath(mount: string, inside = ''): string {
	return below(`${PREFIX}${mount}`, inside);
}

/**
 * The path of a mount, or of `inside` it, at its place: what the site shows the person. Nothing of
 * their own can have this path.
 */
export function siteMountPath(m: PlacedMount, inside = ''): string {
	return m.place ? below(`${m.place}/${m.mount}`, inside) : fixedMountPath(m.mount, inside);
}

/**
 * The mount a path leads to, with the path inside it, or null. The names of mounts are compared
 * by `mountKey`, and the folder that holds one exactly, as folders are. `anyCase` compares that
 * folder by `mountKey` too, as a wikilink does. The names the mounts have now come before every
 * earlier one; a path with an earlier one is marked `old`.
 */
export function mountAt<M extends PlacedMount>(
	mounts: readonly M[],
	path: string,
	{ anyCase = false } = {}
): { mount: M; inside: string; old?: true } | null {
	const segments = segmentsOf(path);
	const same = anyCase
		? (a: string, b: string) => mountKey(a) === mountKey(b)
		: (a: string, b: string) => a === b;
	/** The path inside the mount `name` at `place`, or null when the path is not in it. */
	const insideOf = (name: string, place: string | null): string | null => {
		if (isMountSegment(segments[0]) !== (place === null)) return null;
		const depth = place === null ? 0 : place.split('/').length;
		if (segments.length <= depth) return null;
		const segment = place === null ? segments[0].slice(PREFIX.length).trim() : segments[depth];
		if (mountKey(segment) !== mountKey(name)) return null;
		if (place !== null && !same(segments.slice(0, depth).join('/'), place)) return null;
		return segments.slice(depth + 1).join('/');
	};
	for (const mount of mounts) {
		const fixed = insideOf(mount.mount, null);
		const inside = fixed ?? (mount.place ? insideOf(mount.mount, mount.place) : null);
		if (inside !== null) return { mount, inside };
	}
	for (const mount of mounts) {
		for (const { name, place } of mount.old ?? []) {
			const inside = insideOf(name, place);
			if (inside !== null) return { mount, inside, old: true };
		}
	}
	return null;
}

/**
 * Whether a path is a mount itself under an earlier name in a folder of one's own. The person can
 * give that path to a note or a folder, so only what opens a folder takes it for the mount.
 */
export function isFreeOldPath(at: { inside: string; old?: true } | null, path: string): boolean {
	return Boolean(at?.old) && at?.inside === '' && !isFixedMountPath(path);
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

/**
 * A path as the site shows it to a person: without the mark of the default place. It opens
 * nothing: addresses, form values and links keep the path itself. `Team` can then be a mount or a
 * folder of one's own, so the icon or the owner's name goes with it (`shared-folder.ts`).
 */
export function readablePath(path: string): string {
	return isMountSegment(path) ? path.slice(PREFIX.length) : path;
}

/** A folder's own name: "Obra" for "Projects/Obra", "Team" for the mount "@Team". */
export function folderName(path: string): string {
	return readablePath(path).split('/').at(-1) ?? '';
}
