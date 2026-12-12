import type { McpServer } from '@modelcontextprotocol/server';
import {
	SkillCatalogError,
	SkillsExtension,
	skillEntry,
	type Skill as McpSkill,
	type SkillSource
} from '@modelcontextprotocol/server/ext/skills';
import { logger } from '#lib/server/logger.ts';
import type { Scope } from '#lib/server/notes/scope.ts';
import { listSkills, skillMarkdown, skillSlug, type Skill } from '#lib/server/skills/skills.ts';

const BASE_URI = 'skill://';

/** One fixed text, as in the tools. The log has the details. */
export const INTERNAL_ERROR = 'internal_error: the server could not complete this call';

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
		let dir = `${branch}/${skill.name}`;
		for (let n = 2; used.has(dir); n++) dir = `${branch}-${n}/${skill.name}`;
		used.add(dir);
		return dir;
	});
}

interface Published {
	entry: McpSkill;
	markdown: string;
}

async function publish(scope: Scope): Promise<Published[]> {
	const skills = await listSkills(scope);
	const dirs = skillDirs(skills);
	return Promise.all(
		skills.map(async (skill, i) => {
			const markdown = skillMarkdown(skill);
			const entry = await skillEntry(dirs[i], { 'SKILL.md': markdown }, { baseUri: BASE_URI });
			return { entry, markdown };
		})
	);
}

/**
 * Serves the scope's skills through the official Skills over MCP extension
 * (io.modelcontextprotocol/skills) for clients that support it. Clients without it
 * use the list_skills and get_skill tools, which read the same catalogue.
 */
export function attachSkillsExtension(server: McpServer, scope: Scope): void {
	let catalogue: Promise<Published[]> | null = null;
	// The SDK answers a request that throws with the error's message. Its own error names the
	// skill whose entry is not valid, by the skill's place in the extension.
	const load = () =>
		(catalogue ??= publish(scope).catch((err: unknown) => {
			if (err instanceof SkillCatalogError) throw err;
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
