import { isMountSegment } from '#lib/notes/mount-path.ts';
import type { Mount } from '#lib/server/sharing/sharing.ts';

/**
 * What a caller may see and change. Every note operation takes one.
 * The site user gets `siteScope`; agents get the scope of their connection.
 */
export interface Scope {
	/** Whose notes this scope reads and writes. */
	userId: string;
	/** Who acts, when it is not the owner: the recipient working in a shared folder. */
	actorId?: string;
	/** Null when the caller is the user on the site. */
	connectionId: string | null;
	canWrite: boolean;
	/** Folder paths the caller is limited to (sub-folders included). Null means every folder. */
	folderPaths: string[] | null;
	/**
	 * Folders shared with this user that the caller may use, when `folderPaths` is set.
	 * With `folderPaths` null every share is in scope.
	 */
	sharedFolderIds?: string[];
	/** Mounted folders this connection no longer sees: a team space whose admin revoked the person's connections. */
	hiddenFolderIds?: string[];
	/** For a recipient inside a shared folder: the owner's path of that folder, never shown to them. */
	pathBase?: string;
	/**
	 * Inside a mounted folder whose skills and playbooks the actor may not change: they steer
	 * the assistants of the owner (`share`) or of every member (`team`).
	 */
	skillsLocked?: 'share' | 'team';
	/**
	 * Inside a team space: who acts there, the person on the site or an agent. The space hides
	 * nothing from its members, so links left by a move follow the rules of one's own notebook.
	 */
	teamSpace?: 'site' | 'agent';
	/**
	 * In a mount: the scope of the caller and the mount it acts in, so that a change that waited
	 * can read both again (`scopeNow`).
	 */
	through?: { caller: Scope; mount: Mount };
	/** Agents never see private folders and never write protected notes. */
	agent: boolean;
}

/**
 * The person a scope acts for, as the worker pool counts them (decision 0138): the person who
 * acts in a shared folder or a team space, or the owner. A connection is its person.
 */
export function personOf(scope: Scope): string {
	return scope.actorId ?? scope.userId;
}

export function siteScope(userId: string): Scope {
	return { userId, connectionId: null, canWrite: true, folderPaths: null, agent: false };
}

/**
 * Why a change was refused, for callers that explain it in their own words (the site):
 * `access` read-only access, `protected` a protected note or folder, `skills_team` and
 * `skills_share` a skill or playbook the caller may not change, `marked` a folder that is or
 * holds a private or protected folder, `shared` a folder that is or holds a shared folder,
 * `hidden` a folder that holds content the caller cannot see or change, `mount_root` the
 * root of a mounted folder, `across` a move between two notebooks, `private_share` a shared
 * folder moved under a private one, `share_overlap` a move that nests two shares with the
 * same person, `too_long` a path over the cap, `dot_name` a new name that starts with a dot,
 * `invisible` a new name with control or invisible characters, `suspended` a change of a person
 * whose account is suspended, whom the site leads to the notice (`noticeWhenSuspended`).
 */
export type NoteErrorReason =
	| 'access'
	| 'protected'
	| 'skills_team'
	| 'skills_share'
	| 'marked'
	| 'shared'
	| 'hidden'
	| 'mount_root'
	| 'across'
	| 'among_skills'
	| 'private_share'
	| 'share_overlap'
	| 'too_long'
	| 'dot_name'
	| 'invisible'
	| 'suspended';

/** The longest folder path, and the longest note path without its `.md`, in characters. */
export const MAX_PATH_LENGTH = 512;

/** Length in characters (code points), the way the path cap counts. */
export function charLength(text: string): number {
	return [...text].length;
}

/** The words of an error, with `name` around each path: what its reader calls that path. */
export type ErrorText = (name: (path: string) => string) => string;

/** `T` when it is a text written in the code; `never` for `string` and for a template with values. */
type FixedText<T extends string> = T extends string
	? Record<never, never> extends Record<T, true>
		? never
		: T
	: never;

/**
 * A refusal of a note operation. Its text reaches the person or their assistant, so a text with
 * a value in it is an `ErrorText` that names each path of the notebook with `name`; any other
 * text with values does not compile. In a mount `actInMount` puts in the paths the caller sees.
 */
export class NoteError<const T extends string = string> extends Error {
	readonly #text: string | ErrorText;
	/** The refused operation was on a folder shared with the caller or in a team space. */
	inMount = false;

	constructor(
		readonly code:
			| 'not_found'
			| 'forbidden'
			| 'read_only'
			| 'conflict'
			| 'exists'
			| 'invalid_path'
			| 'invalid_request'
			| 'limit'
			| 'storage_full'
			| 'too_large'
			| 'busy',
		text: FixedText<T> | ErrorText,
		readonly reason?: NoteErrorReason
	) {
		super(typeof text === 'string' ? text : text((path) => path));
		this.#text = text;
	}

	/** Writes the message again with the names `name` gives the paths. */
	namePaths(name: (path: string) => string): void {
		if (typeof this.#text !== 'string') this.message = this.#text(name);
	}
}

/**
 * Normalises a user or agent supplied path, to address a note that exists or a new one.
 * Unicode NFC, `.md` added when missing and written in lower case. Rejects empty segments,
 * `.` and `..`, control characters and broken Unicode. A new path is checked further by
 * `assertNewPath`, which holds the length cap too, so a stored path always opens.
 */
export function normalizeNotePath(input: string): string {
	const path = normalizeFolderPath(input);
	if (!path) throw new NoteError('invalid_path', 'A note path is required');
	return /\.md$/i.test(path) ? `${path.slice(0, -3)}.md` : `${path}.md`;
}

export function normalizeFolderPath(input: string): string {
	// A lone surrogate cannot be stored: the database would keep another character.
	if (/\p{Cs}/u.test(input)) throw new NoteError('invalid_path', 'Invalid path: broken Unicode');
	const trimmed = input
		.normalize('NFC')
		.trim()
		.replace(/\\/g, '/')
		.replace(/^\/+|\/+$/g, '');
	if (trimmed === '') return '';
	const segments = trimmed.split('/').map((s) => s.trim());
	const invalid = () => new NoteError('invalid_path', (name) => `Invalid path: "${name(input)}"`);
	if (isMountSegment(segments[0])) throw invalid();
	for (const s of segments) {
		// Control characters, and the characters that wikilinks use as syntax.
		// eslint-disable-next-line no-control-regex
		if (s === '' || s === '.' || s === '..' || /[\u0000-\u001f[\]|#^]/.test(s)) {
			throw invalid();
		}
	}
	return segments.join('/');
}

/* Written as code points: the characters themselves would be invisible in this file. */
const cp = (...codes: number[]) => String.fromCodePoint(...codes);

/** The tag letters of a region code, as a subdivision flag writes them. */
const tags = (code: string) => [...code].map((c) => cp(0xe0000 + c.charCodeAt(0))).join('');
/**
 * The subdivision flags emoji keyboards offer (England, Scotland, Wales): a black flag, the
 * region code in tag letters, a cancel tag. No other text may hide in tag characters.
 */
const TAG_FLAG = new RegExp(
	`${cp(0x1f3f4)}(?:${['gbeng', 'gbsct', 'gbwls'].map(tags).join('|')})${cp(0xe007f)}`,
	'gu'
);
/**
 * One emoji or text presentation selector (VS15, VS16) right after a visible character that
 * is not ASCII, or in a keycap (a digit, VS16, the enclosing keycap).
 */
const VARIATION = new RegExp(
	`(?<=[^\\p{DI}\\s\\p{ASCII}])[${cp(0xfe0e)}${cp(0xfe0f)}]|(?<=[0-9])${cp(0xfe0f)}(?=${cp(0x20e3)})`,
	'gu'
);
/** One zero-width joiner or non-joiner between two visible characters that are not ASCII. */
const JOINER = new RegExp(
	`(?<=[^\\p{DI}\\s\\p{ASCII}])[${cp(0x200c)}${cp(0x200d)}](?=[^\\p{DI}\\s\\p{ASCII}])`,
	'gu'
);
/**
 * Controls, line and paragraph separators, noncharacters, format characters and every other
 * character Unicode lets a renderer hide (zero-width space, direction marks and overrides, tag
 * characters, variation selectors, fillers), once the uses above are taken out.
 */
const INVISIBLE =
	/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Noncharacter_Code_Point}\p{Default_Ignorable_Code_Point}]/u;
/** Characters that draw nothing, for a name that would look blank. */
const BLANK = new RegExp(`^[\\s${cp(0x2800)}]*$`, 'u');

function hidesText(segment: string): boolean {
	const shown = segment.replace(TAG_FLAG, cp(0x1f3f4)).replace(VARIATION, '').replace(JOINER, '');
	return INVISIBLE.test(shown) || BLANK.test(shown);
}

/**
 * The rules for a path that a create, move or rename is about to give a note or a folder,
 * on top of `normalizeNotePath`: at most 512 characters (without `.md` for a note), and no
 * new segment that starts with a dot (Obsidian hides such files and the import leaves them
 * out) or hides text (control and invisible characters). Folders in `existing` are already
 * there, so their names are not checked again: a path stored before these rules still opens,
 * moves, takes new notes and is deleted.
 */
export function assertNewPath(
	path: string,
	kind: 'note' | 'folder',
	existing: ReadonlySet<string> = new Set()
): void {
	if (charLength(kind === 'note' ? path.replace(/\.md$/, '') : path) > MAX_PATH_LENGTH) {
		throw new NoteError('invalid_path', 'Path is too long', 'too_long');
	}
	const segments = path.split('/');
	const fresh = segments.filter(
		(_, i) => i === segments.length - 1 || !existing.has(segments.slice(0, i + 1).join('/'))
	);
	if (fresh.some((s) => s.startsWith('.'))) {
		throw new NoteError(
			'invalid_path',
			(name) => `Invalid path: "${name(path)}". A name cannot start with a dot.`,
			'dot_name'
		);
	}
	const last = fresh.length - 1;
	const names = fresh.map((s, i) => (kind === 'note' && i === last ? s.replace(/\.md$/, '') : s));
	if (names.some(hidesText)) {
		throw new NoteError(
			'invalid_path',
			(name) =>
				`Invalid path: ${JSON.stringify(name(path))}. A name cannot hold control or invisible characters.`,
			'invisible'
		);
	}
}

export function parentFolder(path: string): string {
	const i = path.lastIndexOf('/');
	return i === -1 ? '' : path.slice(0, i);
}

/** Every ancestor folder of a path, outermost first ("a/b/c.md" -> ["a", "a/b"]). */
export function ancestorFolders(path: string): string[] {
	const parts = path.split('/').slice(0, -1);
	return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}

export function isWithin(path: string, folderPath: string): boolean {
	return folderPath === '' || path === folderPath || path.startsWith(`${folderPath}/`);
}
