import { beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUser } from '../../../../tests/helpers/users';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { buildMcpServer, READ_TOOLS, WRITE_TOOLS } from './server';

type Result = { text: string; structured: Record<string, unknown> | undefined; isError: boolean };

const NOTE =
	'# Plan\n\nIntro line.\n\n## Decisions\n\nUse oak for the floor.\n\n## Later\n\nPaint.\n';

let userId: string;

function agent(): Scope {
	return { userId, connectionId: null, canWrite: true, folderPaths: null, agent: true };
}

/** Calls tools through a connected MCP client, as an assistant would. */
async function withClient<T>(
	fn: (call: (name: string, args: object) => Promise<Result>) => Promise<T>
) {
	const server = buildMcpServer(agent(), []);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'structured-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		return await fn(async (name, args) => {
			const r = await client.callTool({ name, arguments: args as Record<string, unknown> });
			const [first] = r.content as { type: string; text: string }[];
			return {
				text: first.text,
				structured: r.structuredContent as Record<string, unknown> | undefined,
				isError: r.isError === true
			};
		});
	} finally {
		await client.close();
		await server.close();
	}
}

beforeEach(async () => {
	userId = await createUser();
	await service.writeNote(siteScope(userId), 'Obra/Plan.md', NOTE);
	await service.writeNote(siteScope(userId), 'Obra/Obra.md', '# Obra\n\n- [[Plan]]\n');
});

describe('structured content holds everything the text result holds', () => {
	it('gives the note text to a client that reads only the structured content', async () => {
		await withClient(async (call) => {
			const whole = await call('read_note', { path: 'Obra/Plan.md' });
			expect(whole.structured?.text).toContain('Use oak for the floor.');
			expect(whole.structured?.text).toContain('Intro line.');

			const part = await call('read_note', { path: 'Obra/Plan.md', section: 'Decisions' });
			expect(part.structured?.text).toContain('Use oak for the floor.');
			expect(part.structured?.text).not.toContain('Paint.');
		});
	});

	it('repeats the text result in the structured content of every tool', async () => {
		const calls: [string, object][] = [
			['start_session', { topic: 'Obra' }],
			['list_skills', {}],
			['get_skill', { name: 'note-conventions' }],
			['read_note', { path: 'Obra/Plan.md' }],
			['read_note', { path: 'Obra/Plan.md', section: 'Decisions' }],
			['read_note', { path: 'Obra/Plan.md', outline: true }],
			['list_notes', {}],
			['list_folders', {}],
			['list_tags', {}],
			['get_note_metadata', { path: 'Obra/Plan.md' }],
			['search_notes', { query: 'oak' }],
			['write_note', { path: 'Obra/New.md', content: '# New\n\nFresh text.' }],
			['edit_note', { path: 'Obra/New.md', content: 'More text.' }],
			['move_note', { from: 'Obra/New.md', to: 'Obra/Moved.md' }],
			['delete_note', { path: 'Obra/Moved.md' }]
		];
		// A new tool must join this list, so its result is checked too.
		expect([...new Set(calls.map(([name]) => name))].sort()).toEqual(
			[...READ_TOOLS, ...WRITE_TOOLS].sort()
		);
		await withClient(async (call) => {
			for (const [name, args] of calls) {
				const r = await call(name, args);
				expect(r.isError, `${name}: ${r.text}`).toBe(false);
				expect(r.structured?.text, name).toBe(r.text);
			}
		});
	});
});
