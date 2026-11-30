import { beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { MAX_DESCRIPTION_CHARS, noteDescription } from '#lib/markdown/extract.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { createShare } from '#lib/server/sharing/sharing.ts';
import { buildMcpServer } from './server';
import { connectorInstructions } from './instructions';

type Hit = { path: string; description?: string; excerpt: string };

let userId: string;
let site: Scope;

function agent(overrides: Partial<Scope> = {}): Scope {
	return {
		userId,
		connectionId: null,
		canWrite: true,
		folderPaths: null,
		agent: true,
		...overrides
	};
}

/** Calls search_notes through a connected MCP client, as an assistant would. */
async function search(scope: Scope, query: string): Promise<{ text: string; hits: Hit[] }> {
	const server = buildMcpServer(scope, []);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'search-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		const result = await client.callTool({ name: 'search_notes', arguments: { query } });
		const [first] = result.content as { type: string; text: string }[];
		const structured = result.structuredContent as { hits: Hit[] } | undefined;
		return { text: first.text, hits: structured?.hits ?? [] };
	} finally {
		await client.close();
		await server.close();
	}
}

/** Each hit without its excerpt, keeping whether it has a description key at all. */
const summaries = (hits: Hit[]) =>
	hits.map((h) =>
		'description' in h ? { path: h.path, description: h.description } : { path: h.path }
	);

const withDescription = (description: string, body: string) =>
	`---\ndescription: ${description}\ntags: [obra]\n---\n# Note\n\n${body}\n`;

beforeEach(async () => {
	userId = await createUser();
	site = siteScope(userId);
});

describe('search_notes returns each hit’s description', () => {
	it('returns the description with the path and the excerpt, and none for a note without one', async () => {
		await service.writeNote(
			site,
			'Obra/Orçamento.md',
			withDescription('Budget of the kitchen works, by supplier.', 'The kitchen tiles cost more.')
		);
		await service.writeNote(site, 'Obra/Notas.md', '# Notas\n\nCall about the kitchen floor.');

		const { text, hits } = await search(agent(), 'kitchen');
		const byPath = new Map(hits.map((h) => [h.path, h]));
		const described = byPath.get('Obra/Orçamento.md')!;
		expect(summaries([described])).toEqual([
			{ path: 'Obra/Orçamento.md', description: 'Budget of the kitchen works, by supplier.' }
		]);
		expect(described.excerpt).toContain('**kitchen**');
		// A hit without a description gets no summary; its excerpt stays.
		const plain = byPath.get('Obra/Notas.md')!;
		expect(plain).not.toHaveProperty('description');
		expect(plain.excerpt).toContain('**kitchen**');

		expect(text).toContain(
			'- Obra/Orçamento.md\n  description: Budget of the kitchen works, by supplier.\n  '
		);
		expect(text).toMatch(/- Obra\/Notas\.md\n {2}[^\n]*\*\*kitchen\*\*/);
		expect(text.match(/description:/g)).toHaveLength(1);
		// The description is text people wrote, so it sits inside the data fence.
		const begin = text.indexOf('<<<begin search results');
		const end = text.indexOf('<<<end search results');
		const at = text.indexOf('Budget of the kitchen works');
		expect(begin).toBeGreaterThanOrEqual(0);
		expect(at).toBeGreaterThan(begin);
		expect(at).toBeLessThan(end);
	});

	it('follows the note: an edit that changes or removes the description changes the hit', async () => {
		await service.writeNote(site, 'plan.md', withDescription('First plan.', 'kitchen'));
		expect((await search(agent(), 'kitchen')).hits[0].description).toBe('First plan.');
		await service.writeNote(site, 'plan.md', withDescription('Second plan.', 'kitchen'));
		expect((await search(agent(), 'kitchen')).hits[0].description).toBe('Second plan.');
		await service.writeNote(site, 'plan.md', '# Plan\n\nkitchen');
		expect((await search(agent(), 'kitchen')).hits[0]).not.toHaveProperty('description');
	});

	it('takes only a text value, on one line, and cuts a long one', async () => {
		await service.writeNote(site, 'number.md', '---\ndescription: 42\n---\nkitchen');
		await service.writeNote(site, 'empty.md', '---\ndescription: "  "\n---\nkitchen');
		await service.writeNote(
			site,
			'folded.md',
			'---\ndescription: |\n  Two lines\n  of kitchen text.\n---\nkitchen'
		);
		await service.writeNote(
			site,
			'long.md',
			`---\ndescription: ${'word '.repeat(100)}\n---\nkitchen`
		);
		const hits = new Map((await search(agent(), 'kitchen')).hits.map((h) => [h.path, h]));
		expect(hits.get('number.md')).not.toHaveProperty('description');
		expect(hits.get('empty.md')).not.toHaveProperty('description');
		expect(hits.get('folded.md')?.description).toBe('Two lines of kitchen text.');
		const long = hits.get('long.md')?.description ?? '';
		expect([...long]).toHaveLength(MAX_DESCRIPTION_CHARS);
		expect(long.endsWith('…')).toBe(true);
		expect(noteDescription({ description: 'x'.repeat(400) }, Infinity)).toHaveLength(400);
	});
});

describe('the description obeys the connection’s scope', () => {
	const hidden = 'Hidden summary of the kitchen diary.';

	beforeEach(async () => {
		await service.writeNote(site, 'Obra/plan.md', withDescription('Visible plan.', 'kitchen'));
		await service.writeNote(site, 'Diário/hoje.md', withDescription(hidden, 'kitchen'));
		await service.writeNote(
			site,
			'Casa/lista.md',
			withDescription('Out of scope list.', 'kitchen')
		);
		await service.setFolderFlags(userId, 'Diário', { isPrivate: true });
	});

	it('never returns a description from a private folder or a folder outside the connection', async () => {
		const all = await search(agent(), 'kitchen');
		expect(all.hits.map((h) => h.path).sort()).toEqual(['Casa/lista.md', 'Obra/plan.md']);
		expect(all.text).not.toContain(hidden);
		expect(JSON.stringify(all.hits)).not.toContain(hidden);

		const limited = await search(agent({ folderPaths: ['Obra'] }), 'kitchen');
		expect(summaries(limited.hits)).toEqual([
			{ path: 'Obra/plan.md', description: 'Visible plan.' }
		]);
		expect(limited.text).not.toContain(hidden);
		expect(limited.text).not.toContain('Out of scope list.');

		// A search for the description's own words finds nothing the connection cannot see.
		const byWords = await search(agent({ folderPaths: ['Obra'] }), '"Out of scope list"');
		expect(byWords.hits).toEqual([]);
		expect(byWords.text).toBe('(no matches)');
		expect((await search(agent(), 'diary')).text).toBe('(no matches)');
	});

	it('returns a shared folder’s description only once the share is accepted', async () => {
		const owner = await createUser('Ana');
		await service.writeNote(
			siteScope(owner),
			'Projetos/Menu.md',
			withDescription('The menu of the restaurant.', 'bacalhau')
		);
		await service.writeNote(
			siteScope(owner),
			'Pendente/Menu.md',
			withDescription('A pending summary.', 'bacalhau')
		);
		const [projetos] = await service.folderIdsByPath(owner, ['Projetos']);
		const [pendente] = await service.folderIdsByPath(owner, ['Pendente']);
		const email = `${userId}@example.test`;
		await shareAccepted({ ownerId: owner, folderId: projetos, email, access: 'read' });
		await createShare({ ownerId: owner, folderId: pendente, email, access: 'read' });

		const { text, hits } = await search(agent(), 'bacalhau');
		expect(summaries(hits)).toEqual([
			{ path: '@Projetos/Menu.md', description: 'The menu of the restaurant.' }
		]);
		expect(text).not.toContain('A pending summary.');
	});
});

describe('the tool description and the connector instructions', () => {
	it('say that search_notes returns the description', async () => {
		const server = buildMcpServer(agent(), []);
		const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
		await server.connect(serverSide);
		const client = new Client({ name: 'search-test', version: '1.0.0' });
		await client.connect(clientSide);
		try {
			const tool = (await client.listTools()).tools.find((t) => t.name === 'search_notes');
			expect(tool?.description).toContain('description');
		} finally {
			await client.close();
			await server.close();
		}
		expect(connectorInstructions(agent())).toMatch(/search_notes returns it with each hit/);
	});
});
