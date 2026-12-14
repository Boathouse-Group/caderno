import { beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { folderSharedWith } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { buildMcpServer, OUTLINE_HINT, READ_TOOLS, WRITE_TOOLS } from './server';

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

	it('gives the section value of each heading in the outline, in the text and the keys', async () => {
		await service.writeNote(
			siteScope(userId),
			'Obra/Log.md',
			'# Log\n## 2026-11-28\n### Detalhe\na\n## 2026-11-29\n### Detalhe\nb\n## #tag\n### X\n### X\n'
		);
		await withClient(async (call) => {
			const r = await call('read_note', { path: 'Obra/Log.md', outline: true });
			const [header, hint, , ...rest] = r.text.split('\n');
			expect(header).toBe('[path: "Obra/Log.md" | version: 1]');
			expect(hint).toBe(OUTLINE_HINT);
			expect(rest.slice(0, -1)).toEqual([
				'- Log (line 1)',
				'  - 2026-11-28 (line 2)',
				'    - Detalhe (line 3, section: "2026-11-28 > Detalhe")',
				'  - 2026-11-29 (line 5)',
				'    - Detalhe (line 6, section: "2026-11-29 > Detalhe")',
				'  - #tag (line 8, section: "# #tag")',
				'    - X (line 9, no section value: use old_text)',
				'    - X (line 10, no section value: use old_text)'
			]);
			expect(r.structured?.outline).toEqual([
				{ depth: 1, text: 'Log', line: 1, section: 'Log' },
				{ depth: 2, text: '2026-11-28', line: 2, section: '2026-11-28' },
				{ depth: 3, text: 'Detalhe', line: 3, section: '2026-11-28 > Detalhe' },
				{ depth: 2, text: '2026-11-29', line: 5, section: '2026-11-29' },
				{ depth: 3, text: 'Detalhe', line: 6, section: '2026-11-29 > Detalhe' },
				{ depth: 2, text: '#tag', line: 8, section: '# #tag' },
				{ depth: 3, text: 'X', line: 9, section: null },
				{ depth: 3, text: 'X', line: 10, section: null }
			]);

			const twice = await call('edit_note', {
				path: 'Obra/Log.md',
				content: 'c',
				section: 'Detalhe'
			});
			expect(twice.isError).toBe(true);
			expect(twice.text).toContain('- "2026-11-29 > Detalhe" (line 6)');
			const ok = await call('edit_note', {
				path: 'Obra/Log.md',
				content: 'c',
				section: '2026-11-29 > Detalhe'
			});
			expect(ok.isError, ok.text).toBe(false);
		});
	});

	it('repeats the text result in the structured content of every tool', async () => {
		await folderSharedWith(userId, 'Jardim');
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
			['delete_note', { path: 'Obra/Moved.md' }],
			['move_folder', { folder: '@Jardim', into: 'Obra' }],
			['delete_folder', { path: 'Obra', recursive: true }]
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
