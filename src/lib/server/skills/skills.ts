import { createHash } from 'node:crypto';
import { splitFrontmatter, noteNameFromPath } from '#lib/markdown/extract.ts';
import { NoteError, type Scope } from '#lib/server/notes/scope.ts';
import { notesWithContent } from '#lib/server/notes/service.ts';
import {
	mountKey,
	mountPath,
	mountsForScope,
	scopeInMount,
	skillsFingerprint,
	splitMountPath,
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

function fromContent(
	content: string,
	fallbackName: string
): Pick<Skill, 'name' | 'description' | 'body' | 'defaultVersion'> {
	const { frontmatter, body } = splitFrontmatter(content);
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
			...fromContent(content, noteNameFromPath(file)),
			kind: 'base',
			folder: null,
			path: null,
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
export function newerDefault(copy: Skill, base: Skill): boolean {
	return copy.defaultVersion !== null && copy.defaultVersion !== base.defaultVersion;
}

/** The folder a skill note applies to: '' for `Skills/x.md`, 'Work' for `Work/Skills/x.md`. */
export function skillFolderOf(path: string): string | null {
	const parts = path.split('/');
	if (parts.length < 2 || parts[parts.length - 2] !== SKILLS_FOLDER) return null;
	return parts.slice(0, -2).join('/');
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
			...fromContent(n.content, noteNameFromPath(n.path)),
			kind: folder === '' ? 'user' : 'folder',
			folder: folder === '' ? null : folder,
			path: n.path,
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
		const inMount = scopeInMount(scope, m);
		const skills = (await notebookSkills(inMount)).map((k) => ({
			...k,
			kind: 'folder' as const,
			folder: mountPath(m, k.folder ?? m.folderPath),
			path: k.path ? mountPath(m, k.path) : null,
			source: m.kind,
			sourceName: m.ownerName
		}));
		const playbooks =
			m.kind === 'share'
				? (await notebookPlaybooks(inMount)).map((p) => ({ ...p, path: mountPath(m, p.path) }))
				: [];
		if (skills.length === 0 && playbooks.length === 0) continue;
		const fingerprint = skillsFingerprint(skills, playbooks);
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
	const parts = splitMountPath(path);
	if (!parts) return true;
	const mount = (await mountsForScope(scope)).find(
		(m) => mountKey(m.mount) === mountKey(parts.mount)
	);
	if (!mount) return false;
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

/** Finds a skill by name or by note path. A name shared by several skills needs the path. */
export async function getSkill(scope: Scope, nameOrPath: string): Promise<Skill> {
	const wanted = nameOrPath.trim();
	const skills = await listSkills(scope);
	const byPath = skills.find((s) => s.path && s.path.toLowerCase() === wanted.toLowerCase());
	if (byPath) return byPath;
	const slug = skillSlug(wanted);
	const matches = skills.filter((s) => s.name === slug);
	if (matches.length === 0) throw new NoteError('not_found', `No skill named "${wanted}"`);
	// The person's general skills (Skills/) override a built-in one with the same name;
	// folder skills, shared ones included, never shadow a built-in skill.
	const ambiguous = (list: Skill[]) =>
		new NoteError(
			'invalid_request',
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

/** Skills that apply inside `folder`: its own and those of every parent folder. */
export function skillsForFolder(skills: Skill[], folder: string): Skill[] {
	return skills.filter(
		(s) =>
			s.kind === 'folder' && s.folder && (folder === s.folder || folder.startsWith(`${s.folder}/`))
	);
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

/** `SKILL.md` content for the Skills over MCP extension: front matter `name` and `description`, then the body. */
export function skillMarkdown(skill: Skill): string {
	const description = skill.description.replace(/\n/g, ' ').replace(/"/g, '\\"');
	return `---\nname: ${skill.name}\ndescription: "${description}"\n---\n\n${skill.body}\n`;
}
