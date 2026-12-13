import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { SkillsClient } from '@modelcontextprotocol/client/ext/skills';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { note } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import { writeNote } from '#lib/server/notes/service.ts';
import { baseSkills, listSkills } from '#lib/server/skills/skills.ts';
import { buildMcpServer } from './server';

/* The notebook's skills as a client of the Skills over MCP extension gets them. */

const BASE = baseSkills.map((s) => s.name);

let userId: string;
beforeEach(async () => {
	userId = await createUser('Ana');
});
afterEach(() => vi.restoreAllMocks());

/** Writes a skill of the person's, with its description in YAML single quotes. */
async function skill(name: string, description: string, body = 'Body.'): Promise<void> {
	const quoted = `'${description.replaceAll("'", "''")}'`;
	const content = `---\ndescription: ${quoted}\n---\n${body}`;
	await writeNote(siteScope(userId), `Skills/${name}.md`, content);
}

async function withSkills<T>(
	fn: (skills: SkillsClient, client: Client, scope: Scope) => Promise<T>
): Promise<T> {
	const scope: Scope = {
		userId,
		connectionId: null,
		canWrite: true,
		folderPaths: null,
		agent: true
	};
	const server = buildMcpServer(scope, await listSkills(scope));
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'skills-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		return await fn(new SkillsClient(client), client, scope);
	} finally {
		await client.close();
		await server.close();
	}
}

const textOf = (r: unknown) => (r as { content: { text: string }[] }).content[0].text;

describe('the description of a skill', () => {
	it('arrives as written, whatever its characters', async () => {
		const descriptions: Record<string, string> = {
			padrao: 'Match \\d+ in a name',
			aspas: 'Say "yes" or \'no\' \\" # not a comment: really',
			separador: '--- {a: [b]} & *c !d %e @f `g`\t🍳',
			quebras: 'One\u2028two\u2029three\u0085four\u007f'
		};
		for (const [name, text] of Object.entries(descriptions)) await skill(name, text);
		await writeNote(
			siteScope(userId),
			'Skills/linhas.md',
			'---\ndescription: |\n  First line\n  ---\n  Third line\n---\nBody.'
		);
		await withSkills(async (skills) => {
			const { skills: entries } = await skills.list();
			const listed = Object.fromEntries(
				entries.map((s) => [s.frontmatter.name, s.frontmatter.description])
			);
			expect(listed).toMatchObject({
				...descriptions,
				linhas: 'First line\n---\nThird line'
			});
			const entry = entries.find((s) => s.frontmatter.name === 'padrao')!;
			const file = await skills.read(entry);
			expect(file.verified).toBe(true);
			expect(file.text).toContain('Body.');
		});
	});

	it('has no character that a YAML reader can take for a line break or refuse', async () => {
		await skill('quebras', 'One\u2028two\u2029three\u0085four\u007f');
		await withSkills(async (skills) => {
			const { skill: entry } = await skills.get('skill://user/quebras/SKILL.md');
			const { text } = await skills.read(entry);
			expect(text).toContain('description: "One\\u2028two\\u2029three\\u0085four\\u007f"\n');
		});
	});

	it('arrives for a skill whose name YAML reads as a number', async () => {
		await skill('2026', 'Rules of the year');
		await withSkills(async (skills) => {
			const { skill: entry } = await skills.get('skill://user/2026/SKILL.md');
			expect(entry.frontmatter).toEqual({ name: '2026', description: 'Rules of the year' });
		});
	});

	it('is cut at the limit of the extension only, in whole characters', async () => {
		const fits = '🍳'.repeat(1024);
		const long = `${'🍳'.repeat(1030)} the end`;
		await skill('cabe', fits);
		await skill('longa', long);
		await withSkills(async (skills, client) => {
			const { skills: entries } = await skills.list();
			const described = (name: string) =>
				entries.find((s) => s.frontmatter.name === name)?.frontmatter.description;
			expect(described('cabe')).toBe(fits);
			expect(described('longa')).toBe(`${'🍳'.repeat(1023)}…`);
			const file = await skills.read(entries.find((s) => s.frontmatter.name === 'longa')!);
			expect(file.verified).toBe(true);

			const list = textOf(await client.callTool({ name: 'list_skills', arguments: {} }));
			expect(list).toContain(long);
			const read = await client.callTool({ name: 'get_skill', arguments: { name: 'longa' } });
			expect(textOf(read)).toContain('Body.');
		});
	});
});

describe('a skill the extension cannot serve', () => {
	it('is left out, with a warning that has no text of the note, and the others are served', async () => {
		await skill('tom', 'How to write');
		// No description, and no paragraph to take one from.
		const empty = ['segredo-do-cofre', ...Array.from({ length: 6 }, (_, i) => `cofre-${i}`)];
		for (const name of empty) {
			await writeNote(siteScope(userId), `Skills/${name}.md`, '# Combination 1234');
		}
		const ids = (await db.select({ id: note.id }).from(note).where(eq(note.ownerId, userId))).map(
			(n) => n.id
		);
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);

		await withSkills(async (skills, client) => {
			const { skills: entries } = await skills.list();
			expect(entries.map((s) => s.frontmatter.name).sort()).toEqual([...BASE, 'tom'].sort());

			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn).toHaveBeenCalledWith(
				{
					count: empty.length,
					skills: Array.from({ length: 5 }, () => ({
						note: expect.toBeOneOf(ids) as string,
						source: 'own',
						reason: 'SkillCatalogError',
						nameLength: expect.any(Number) as number,
						descriptionLength: 0
					}))
				},
				'skills left out of the skills extension'
			);
			expect(JSON.stringify(warn.mock.calls)).not.toMatch(/segredo|cofre|combination|1234/i);
			expect(error).not.toHaveBeenCalled();

			// It answers as an address where no skill is.
			const left = 'skill://user/segredo-do-cofre/SKILL.md';
			const none = 'skill://user/nenhuma/SKILL.md';
			for (const uri of [left, none]) {
				await expect(skills.get(uri)).rejects.toThrow(`No skill is served at ${uri}`);
				await expect(client.readResource({ uri })).rejects.toThrow(/not found/i);
			}
			const tom = await client.readResource({ uri: 'skill://user/tom/SKILL.md' });
			expect(JSON.stringify(tom)).toContain('How to write');
			// The tools still give it.
			const read = await client.callTool({
				name: 'get_skill',
				arguments: { name: 'segredo-do-cofre' }
			});
			expect(textOf(read)).toContain('# Combination 1234');
		});
	});
});

it('serves two skills whose names differ only in the hyphen their cut leaves', async () => {
	const name = 'a'.repeat(63);
	await skill(name, 'The short one');
	await skill(`${name} and more`, 'The long one');
	expect((await listSkills(siteScope(userId))).map((s) => s.name)).toContain(`${name}-`);
	const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
	await withSkills(async (skills) => {
		const own = (await skills.list()).skills.filter((s) => s.frontmatter.name === name);
		expect(own.map((s) => s.frontmatter.description).sort()).toEqual([
			'The long one',
			'The short one'
		]);
		expect(own.map((s) => s.uri).sort()).toEqual([
			`skill://user-2/${name}/SKILL.md`,
			`skill://user/${name}/SKILL.md`
		]);
		for (const entry of own) expect((await skills.read(entry)).verified).toBe(true);
		expect(warn).not.toHaveBeenCalled();
	});
});
