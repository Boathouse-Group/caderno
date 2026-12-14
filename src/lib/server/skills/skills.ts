import { createHash } from 'node:crypto';
import {
	noteNameFromPath,
	splitFrontmatter,
	splitFrontmatterBlock,
	trimNewlinesEnd
} from '#lib/markdown/extract.ts';
import { isFixedMountPath, mountAt } from '#lib/notes/mount-path.ts';
import { skillFolderOf } from '#lib/notes/skills.ts';
import { isWithin, NoteError, type Scope } from '#lib/server/notes/scope.ts';
import { notesWithContent } from '#lib/server/notes/service.ts';
import {
	actInMount,
	currentPath,
	fingerprintPath,
	mountPath,
	mountsForScope,
	namedPath,
	skillsFingerprint,
	type Mount
} from '#lib/server/sharing/sharing.ts';

import { SKILLS_FOLDER } from './constants';

export { SKILLS_FOLDER };

const baseFiles = import.meta.glob<string>('./base/*.md', {
	query: '?raw',
	import: 'default',
	eager: true
});

export interface Skill {
	/** Lowercase, hyphenated identifier; unique within its folder. */
	name: string;
	description: string;
	/** `base` ships with the product; `user` lives in `Skills/`; `folder` in `<folder>/Skills/`. */
	kind: 'base' | 'user' | 'folder';
	/** The folder a folder skill applies to. */
	folder: string | null;
	/** Path of the note, for user and folder skills. */
	path: string | null;
	/** Id of the note, which a log line can name; null for a built-in skill. */
	noteId: string | null;
	/** The skill text without its front matter. */
	body: string;
	updatedAt: Date | null;
	/**
	 * Who the skill comes from: the product (`base`), the person's own notebook (`own`), a
	 * folder someone shared whose skills the person accepted (`share`), or their team (`team`).
	 */
	source: 'base' | 'own' | 'share' | 'team';
	/** The sharer's name, or the team's name. */
	sourceName: string | null;
	/**
	 * A built-in skill: a short hash of its shipped file. A person's copy: the hash of the
	 * built-in text it was copied from (front matter `default-version`), when it says so.
	 */
	defaultVersion: string | null;
	/** A general skill of the person's that has a built-in skill's name, and replaces it. */
	replacesBase: boolean;
}

/** Front matter key that records which built-in text a person's copy started from. */
export const DEFAULT_VERSION_KEY = 'default-version';

/** "Arranque do Projeto!" -> "arranque-do-projeto". */
export function skillSlug(text: string): string {
	return (
		text
			.normalize('NFD')
			.replace(/\p{Diacritic}/gu, '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 64) || 'skill'
	);
}

function firstParagraph(body: string): string {
	const paragraph = body
		.split(/\n\s*\n/)
		.map((p) => p.trim())
		.find((p) => p && !p.startsWith('#'));
	return (paragraph ?? '').replace(/\s+/g, ' ').slice(0, 300);
}

/**
 * A skill from its note. `frontmatter` is what the note's last write stored, or the parse of a
 * shipped file: the server never parses a note's YAML outside a parse worker (decision 0138).
 */
function fromContent(
	content: string,
	fallbackName: string,
	frontmatter: Record<string, unknown>
): Pick<Skill, 'name' | 'description' | 'body' | 'defaultVersion'> {
	const { body } = splitFrontmatterBlock(content);
	const name =
		typeof frontmatter.name === 'string' && frontmatter.name.trim()
			? skillSlug(frontmatter.name)
			: skillSlug(fallbackName);
	const description =
		typeof frontmatter.description === 'string' && frontmatter.description.trim()
			? frontmatter.description.trim()
			: firstParagraph(body);
	// YAML reads an unquoted all-digit hash as a number.
	const version = frontmatter[DEFAULT_VERSION_KEY];
	const defaultVersion =
		typeof version === 'string' || typeof version === 'number' ? String(version).trim() : '';
	return { name, description, body: body.trim(), defaultVersion: defaultVersion || null };
}

/** A short hash of a built-in skill's shipped file: it changes whenever the file does. */
function versionOf(content: string): string {
	return createHash('sha256').update(content).digest('hex').slice(0, 12);
}

const baseEntries = Object.entries(baseFiles)
	.map(([file, content]) => {
		const skill: Skill = {
			...fromContent(content, noteNameFromPath(file), splitFrontmatter(content).frontmatter),
			kind: 'base',
			folder: null,
			path: null,
			noteId: null,
			updatedAt: null,
			source: 'base',
			sourceName: null,
			defaultVersion: versionOf(content),
			replacesBase: false
		};
		return { skill, content };
	})
	.sort((a, b) => a.skill.name.localeCompare(b.skill.name));

export const baseSkills: Skill[] = baseEntries.map((e) => e.skill);

/** The path of a person's copy of a built-in skill. */
export function baseCopyPath(name: string): string {
	return `${SKILLS_FOLDER}/${name}.md`;
}

/**
 * The note a person's copy of a built-in skill starts from: the shipped file as it is, with
 * the version of the default it was copied from added to its front matter.
 */
export function baseCopyContent(name: string): string | null {
	const entry = baseEntries.find((e) => e.skill.name === name);
	if (!entry) return null;
	const line = `${DEFAULT_VERSION_KEY}: "${entry.skill.defaultVersion}"`;
	const { content } = entry;
	return /^---\n[\s\S]*?\n---\n/.test(content)
		? content.replace(/^---\n([\s\S]*?)\n---\n/, (_, fm: string) => `---\n${fm}\n${line}\n---\n`)
		: `---\n${line}\n---\n\n${content}`;
}

/** Whether the built-in default changed since a person's copy was made from it. */
export function newerDefault(
	copy: Pick<Skill, 'defaultVersion'>,
	base: Pick<Skill, 'defaultVersion'>
): boolean {
	return copy.defaultVersion !== null && copy.defaultVersion !== base.defaultVersion;
}

/** Text as compared with a shipped file: line endings and trailing whitespace do not count. */
export function comparableText(text: string): string {
	// By hand: the pattern /[ \t]+$/gm takes quadratic time on a long run of spaces.
	return trimNewlinesEnd(text.replace(/\r\n?/g, '\n').split('\n').map(trimSpacesEnd).join('\n'));
}

/** `line` without its trailing spaces and tabs. */
function trimSpacesEnd(line: string): string {
	let end = line.length;
	while (end > 0 && (line[end - 1] === ' ' || line[end - 1] === '\t')) end--;
	return line.slice(0, end);
}

/** Comparable text without the `default-version` line that `baseCopyContent` adds. */
function withoutDefaultVersion(text: string): string {
	const block = /^---\n([\s\S]*?\n)?---(\n|$)/.exec(text);
	if (!block) return text;
	const lines = (block[1] ?? '')
		.split('\n')
		.filter((l) => !new RegExp(`^${DEFAULT_VERSION_KEY}\\s*:`).test(l))
		.join('\n');
	const rest = text.slice(block[0].length);
	return lines.trim() ? `---\n${lines}---${block[2]}${rest}` : rest.replace(/^\n/, '');
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

/**
 * SHA-256 of the comparable text of every shipped file a copy made before copies needed a
 * change can name in `default-version`, by skill and by that version.
 */
const EARLIER_DEFAULTS: Record<string, Record<string, string>> = {
	'note-conventions': {
		'62ca3643fc7f': '7a406dac64f32406553443d1ca97dbb7d5c08b2284a12928bef8330254dfc61b',
		d4ec199dddaf: 'f00551f9709c8f88863bff608e37e608994ac2bcbf5d9aa663b1fdce8c14214d',
		'279be84978da': '47d4f6d11f89277576861d8768d42cf32440c5662c6ac85719a9cb581134aae6'
	},
	'save-session-decisions': {
		'3713cac40af0': 'a30e499e5459412b9a843f4f974851473661d051cc85514b20f91f172f727d95',
		'0562224a62ea': '342e93819114ffbae6fa6d80c7cbc120d51e3d72207baa1b5fb5db0f25b79b4d'
	},
	'session-start-playbook': {
		'35a67ad50988': 'f7fad500d55df1af1aeaea6ed5787e190bdf1b766fd70df62b7532025db30214',
		'438d72d489a7': '375460dd44f5f8ecee02eb594c21cb347f90ad3a6eabfbd122ee78cac996d123'
	},
	'using-the-notebook': {
		'60504c1072ec': '6a4b0087a865a3944495747f73c2e9eecc6c9da593265601600d773185b27d69',
		e99b8de08b1f: 'dc4ac0d5347ad0f78efb226e198b75cc31c601a817d874954c91f6d2f22cf6d4'
	},
	'welcome-interview': {
		'7f0781860e5d': 'e07f277e16b5462098b8005fc28ede41b7c75fee970720612d69376fa40754b8'
	}
};

/** The comparable-text hash of a built-in skill's shipped file at a version, when known. */
export function earlierDefaultHash(name: string, version: string): string | null {
	const versions = Object.hasOwn(EARLIER_DEFAULTS, name) ? EARLIER_DEFAULTS[name] : {};
	return Object.hasOwn(versions, version) ? versions[version] : null;
}

/**
 * Whether `content`, for the built-in skill `name`, says nothing the shipped text does not:
 * without its `default-version` line it is the current shipped file, or the shipped file of
 * the version it names, apart from line endings and trailing whitespace.
 */
export function sameAsDefault(name: string, content: string): boolean {
	const entry = baseEntries.find((e) => e.skill.name === name);
	if (!entry) return false;
	const text = withoutDefaultVersion(comparableText(content));
	if (text === comparableText(entry.content)) return true;
	// Only a text that is an earlier shipped file, apart from that line, has its front matter
	// read: the YAML of any other text could take seconds (decision 0138).
	const hash = sha256(text);
	const versions = Object.hasOwn(EARLIER_DEFAULTS, name) ? EARLIER_DEFAULTS[name] : {};
	if (!Object.values(versions).includes(hash)) return false;
	const version = fromContent(content, name, splitFrontmatter(content).frontmatter).defaultVersion;
	return version !== null && earlierDefaultHash(name, version) === hash;
}

/** Every skill the scope can see: base skills, then the person's, then per-folder ones. */
/** Skills written in a notebook (own, or a shared folder seen through `scope`). */
async function notebookSkills(scope: Scope): Promise<Skill[]> {
	const notes = await notesWithContent(scope, { folderNamed: SKILLS_FOLDER, limit: 500 });
	const own: Skill[] = [];
	for (const n of notes) {
		const folder = skillFolderOf(n.path);
		if (folder === null) continue;
		own.push({
			...fromContent(n.content, noteNameFromPath(n.path), n.frontmatter),
			kind: folder === '' ? 'user' : 'folder',
			folder: folder === '' ? null : folder,
			path: n.path,
			noteId: n.id,
			updatedAt: n.updatedAt,
			source: 'own',
			sourceName: null,
			replacesBase: false
		});
	}
	own.sort(
		(a, b) => (a.folder ?? '').localeCompare(b.folder ?? '') || a.name.localeCompare(b.name)
	);
	return own;
}

/** The playbooks of a notebook seen through `scope`: notes named like one, skills left out. */
async function notebookPlaybooks(scope: Scope): Promise<{ path: string; content: string }[]> {
	const notes = await notesWithContent(scope, { playbooks: true, limit: 1000 });
	return notes
		.filter((n) => skillFolderOf(n.path) === null)
		.map(({ path, content }) => ({ path, content }));
}

export interface SharedSkills {
	mount: Mount;
	skills: Skill[];
	/** The playbooks of a shared folder, accepted with its skills. Paths as the person sees them. */
	playbooks: { path: string; content: string }[];
	/** What the recipient must accept for these skills and playbooks to become active. */
	fingerprint: string;
	accepted: boolean;
}

/**
 * Skills and playbooks that live in folders shared with the person. They are text written by
 * someone else, so they only become active once the recipient accepts this exact set. Team
 * skills and playbooks are active for every member at once: only team admins can write them.
 */
export async function sharedSkills(scope: Scope): Promise<SharedSkills[]> {
	const result: SharedSkills[] = [];
	for (const m of await mountsForScope(scope)) {
		const found = await actInMount(scope, m, async (inside) => ({
			skills: await notebookSkills(inside),
			playbooks: m.kind === 'share' ? await notebookPlaybooks(inside) : []
		}));
		const skills = found.skills.map((k) => ({
			...k,
			kind: 'folder' as const,
			folder: mountPath(scope, m, k.folder ?? m.folderPath),
			path: k.path ? mountPath(scope, m, k.path) : null,
			source: m.kind,
			sourceName: m.ownerName
		}));
		const playbooks = found.playbooks.map((p) => ({ ...p, path: mountPath(scope, m, p.path) }));
		// The set the person accepts is the same wherever they place the folder, and under a new name.
		const fixed = <T extends { path: string | null }>(list: T[]) =>
			list.map((k) => ({ ...k, path: k.path && fingerprintPath(m, k.path) }));
		if (skills.length === 0 && playbooks.length === 0) continue;
		const fingerprint = skillsFingerprint(fixed(found.skills), fixed(found.playbooks));
		const accepted = m.kind === 'team' || m.skillsAcceptedHash === fingerprint;
		result.push({ mount: m, skills, playbooks, fingerprint, accepted });
	}
	return result;
}

/**
 * Whether `start_session` may name this playbook: always in the person's own notebook and in
 * their team space; in a shared folder only once the person accepted its skills and playbooks
 * as they are now. A caller that already holds `sharedSkills(scope)` passes it in.
 */
export async function playbookAccepted(
	scope: Scope,
	path: string,
	shared?: SharedSkills[]
): Promise<boolean> {
	const mount = mountAt(await mountsForScope(scope), path)?.mount;
	if (!mount) return !isFixedMountPath(path);
	if (mount.kind === 'team') return true;
	const set = (shared ?? (await sharedSkills(scope))).find(
		(s) => s.mount.shareId === mount.shareId
	);
	return Boolean(set?.accepted && set.playbooks.some((p) => p.path === path));
}

/**
 * Every active skill the scope can see: base, own, and accepted ones from shared folders. A
 * general skill of the person's with a built-in skill's name replaces it, so the assistant
 * gets one skill under that name.
 */
export async function listSkills(scope: Scope, shared?: SharedSkills[]): Promise<Skill[]> {
	const own = (await notebookSkills(scope)).map((s) =>
		s.kind === 'user' && baseSkills.some((b) => b.name === s.name)
			? { ...s, replacesBase: true }
			: s
	);
	const accepted = (shared ?? (await sharedSkills(scope)))
		.filter((s) => s.accepted)
		.flatMap((s) => s.skills);
	const base = baseSkills.filter((b) => !own.some((s) => s.replacesBase && s.name === b.name));
	return [...base, ...own, ...accepted];
}

/** A person's note that replaces a built-in skill: the built-in skill's name, and whether its default changed since. */
export interface BuiltInCopy {
	name: string;
	newerDefault: boolean;
}

/**
 * The built-in skill a note replaces, as `listSkills` decides it: a general skill
 * (`Skills/<file>.md`) whose name is a built-in skill's. Null for any other note.
 */
export function builtInCopyOf(
	path: string,
	content: string,
	frontmatter: Record<string, unknown>
): BuiltInCopy | null {
	if (skillFolderOf(path) !== '') return null;
	const skill = fromContent(content, noteNameFromPath(path), frontmatter);
	const base = baseSkills.find((b) => b.name === skill.name);
	return base ? { name: base.name, newerDefault: newerDefault(skill, base) } : null;
}

/**
 * The root "Skills" folder of the person's own notebook, as the site shows it: one entry per
 * name. `builtIn` holds the built-in skills the person has no copy of; `copies` the notes that
 * replace one, by path. The built-in skills are never written as notes.
 */
export async function skillsFolder(
	scope: Scope
): Promise<{ builtIn: Skill[]; copies: (BuiltInCopy & { path: string })[] }> {
	const notes = await notesWithContent(scope, { folder: SKILLS_FOLDER, limit: 500 });
	const copies = notes.flatMap((n) => {
		const copy = builtInCopyOf(n.path, n.content, n.frontmatter);
		return copy ? [{ ...copy, path: n.path }] : [];
	});
	return {
		builtIn: baseSkills.filter((b) => !copies.some((c) => c.name === b.name)),
		copies
	};
}

/** Finds a skill by name or by note path. A name shared by several skills needs the path. */
export async function getSkill(scope: Scope, nameOrPath: string): Promise<Skill> {
	const wanted = nameOrPath.trim();
	const skills = await listSkills(scope);
	const path = (await currentPath(scope, wanted)).toLowerCase();
	const byPath = skills.find((s) => s.path?.toLowerCase() === path);
	if (byPath) return byPath;
	const slug = skillSlug(wanted);
	const matches = skills.filter((s) => s.name === slug);
	if (matches.length === 0) {
		const named = await namedPath(scope, wanted);
		throw new NoteError('not_found', () => `No skill named "${named}"`);
	}
	// The person's general skills (Skills/) override a built-in one with the same name;
	// folder skills, shared ones included, never shadow a built-in skill.
	const ambiguous = (list: Skill[]) =>
		new NoteError(
			'invalid_request',
			// The paths of skills are the caller's already.
			() =>
				`Several skills are named "${slug}": ${list.map((s) => s.path).join(', ')}. Pass the path.`
		);
	const general = matches.filter((s) => s.kind === 'user');
	if (general.length > 1) throw ambiguous(general);
	if (general[0]) return general[0];
	const base = matches.find((s) => s.kind === 'base');
	if (base) return base;
	if (matches.length > 1) throw ambiguous(matches);
	return matches[0];
}

/**
 * Skills that apply inside `folder`: its own and those of every parent folder. An assistant has no
 * path of a mount below a folder of the person's own, so the rules of one stay out of the other.
 */
export function skillsForFolder(skills: Skill[], folder: string): Skill[] {
	return skills.filter((s) => s.kind === 'folder' && s.folder && isWithin(folder, s.folder));
}

/**
 * Where a skill comes from, in one short phrase for agents: its source first (built in,
 * yours, a folder shared by someone, a team), then the note. Names people chose are quoted.
 */
export function skillOrigin(skill: Skill): string {
	if (skill.source === 'base') return 'built in';
	const where =
		skill.kind === 'user'
			? (skill.path ?? 'Skills')
			: `rules for ${JSON.stringify(`${skill.folder}/`)}, ${JSON.stringify(skill.path)}`;
	const name = JSON.stringify(
		(skill.sourceName ?? '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'unknown'
	);
	if (skill.source === 'share') return `folder shared by ${name}, accepted by the user; ${where}`;
	if (skill.source === 'team') return `team ${name}; ${where}`;
	if (skill.replacesBase) return `yours, replaces the built-in one; ${where}`;
	return `yours; ${where}`;
}

/** The note a new skill starts from: its name and when to use it, then its title. */
export function skillTemplate(title: string, description: string): string {
	return `---\nname: ${skillSlug(title)}\ndescription: ${JSON.stringify(description)}\n---\n\n# ${title}\n\n`;
}

/**
 * `SKILL.md` content for the Skills over MCP extension: front matter `name` and `description`,
 * then the body. A JSON string is a valid YAML string on one line; the name is one too, since
 * YAML reads a name such as `2026` as a number. The characters that JSON leaves as they are, and
 * that a YAML reader can take for a line break or refuse, are escaped as well.
 */
export function skillMarkdown(skill: Pick<Skill, 'name' | 'description' | 'body'>): string {
	const description = JSON.stringify(skill.description.toWellFormed()).replace(
		/[\u007f-\u009f\u2028\u2029\ufeff]/g,
		(c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
	);
	return `---\nname: ${JSON.stringify(skill.name)}\ndescription: ${description}\n---\n\n${skill.body}\n`;
}
