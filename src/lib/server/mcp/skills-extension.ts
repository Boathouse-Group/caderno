import type { McpServer } from '@modelcontextprotocol/server';
import {
	SkillsExtension,
	skillEntry,
	type Skill as McpSkill,
	type SkillSource
} from '@modelcontextprotocol/server/ext/skills';
import { logger } from '#lib/server/logger.ts';
import { charLength, type Scope } from '#lib/server/notes/scope.ts';
import { listSkills, skillMarkdown, skillSlug, type Skill } from '#lib/server/skills/skills.ts';

const BASE_URI = 'skill://';

/** One fixed text, as in the tools. The log has the details. */
export const INTERNAL_ERROR = 'internal_error: the server could not complete this call';

/** The skill's name in the extension, which refuses one that ends with a hyphen after a cut. */
const entryName = (skill: Pick<Skill, 'name'>) => skill.name.replace(/-+$/, '');

/**
 * Folder of a skill in the extension's namespace; its last segment is the skill name. Each
 * source has its own branch (an own folder and a mount with the same name never share one),
 * and two folders whose names give the same slug get a number.
 */
export function skillDirs(skills: Skill[]): string[] {
	const used = new Set<string>();
	return skills.map((skill) => {
		const branch =
			skill.source === 'base'
				? 'base'
				: skill.kind === 'user'
					? 'user'
					: `${skill.source === 'own' ? 'folders' : skill.source === 'share' ? 'shared' : 'team'}/${skillSlug(skill.folder ?? '')}`;
		const name = entryName(skill);
		let dir = `${branch}/${name}`;
		for (let n = 2; used.has(dir); n++) dir = `${branch}-${n}/${name}`;
		used.add(dir);
		return dir;
	});
}

interface Published {
	entry: McpSkill;
	markdown: string;
}

/** The longest description the extension accepts, in characters (code points). */
const MAX_DESCRIPTION = 1024;

/** The description the extension gets: one over its limit is cut, with an ellipsis at its end. */
function cutDescription(text: string): string {
	const characters = [...text];
	if (characters.length <= MAX_DESCRIPTION) return text;
	return `${characters.slice(0, MAX_DESCRIPTION - 1).join('')}…`;
}

/** How many of the skills left out the log line describes; the count has them all. */
const MAX_LOGGED = 5;

/**
 * Logs the skills left out, in one line. The SDK's message can hold the skill's name, which a
 * person wrote, so the line has the note's id and the lengths the SDK checks.
 */
function logLeftOut(left: { skill: Skill; err: unknown }[]): void {
	if (left.length === 0) return;
	logger.warn(
		{
			count: left.length,
			skills: left.slice(0, MAX_LOGGED).map(({ skill, err }) => ({
				note: skill.noteId,
				source: skill.source,
				reason: err instanceof Error ? err.name : 'Error',
				nameLength: skill.name.length,
				descriptionLength: charLength(skill.description)
			}))
		},
		'skills left out of the skills extension'
	);
}

/**
 * The scope's skills as entries of the extension. A skill that does not pass the SDK's checks
 * is left out and the others stay, each at the address it has with that skill in the list.
 */
async function publish(scope: Scope): Promise<Published[]> {
	const skills = await listSkills(scope);
	const dirs = skillDirs(skills);
	const left: { skill: Skill; err: unknown }[] = [];
	const entries = await Promise.all(
		skills.map(async (skill, i) => {
			try {
				const description = cutDescription(skill.description);
				const markdown = skillMarkdown({ ...skill, name: entryName(skill), description });
				const entry = await skillEntry(dirs[i], { 'SKILL.md': markdown }, { baseUri: BASE_URI });
				return { entry, markdown };
			} catch (err) {
				left.push({ skill, err });
				return null;
			}
		})
	);
	logLeftOut(left);
	return entries.filter((e) => e !== null);
}

/**
 * Serves the scope's skills through the official Skills over MCP extension
 * (io.modelcontextprotocol/skills) for clients that support it. Clients without it
 * use the list_skills and get_skill tools, which read the same catalogue.
 */
export function attachSkillsExtension(server: McpServer, scope: Scope): void {
	let catalogue: Promise<Published[]> | null = null;
	// The SDK answers a request that throws with the error's message.
	const load = () =>
		(catalogue ??= publish(scope).catch((err: unknown) => {
			logger.error({ err }, 'skills extension failed');
			throw new Error(INTERNAL_ERROR);
		}));
	const source: SkillSource = {
		async list() {
			return { skills: (await load()).map((p) => p.entry) };
		},
		async get(uri) {
			return (await load()).find((p) => p.entry.uri === uri)?.entry;
		},
		async read(uri) {
			const found = (await load()).find((p) => p.entry.uri === uri);
			return found ? { text: found.markdown, mimeType: 'text/markdown' } : undefined;
		}
	};
	new SkillsExtension({
		source,
		baseUri: BASE_URI,
		onWarning: (warning) => logger.warn({ warning }, 'skills extension warning')
	}).attach(server);
}
