import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { callTool } from '../../../../tests/helpers/mcp';
import { folderSharedWith } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { userSuspension } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as notes from '#lib/server/notes/service.ts';
import { connectorInstructions } from './instructions';
import { buildMcpServer, READ_TOOLS, WRITE_TOOLS } from './server';

async function listedTools(canWrite: boolean) {
	const userId = await createUser();
	const server = buildMcpServer(
		{ userId, connectionId: null, canWrite, folderPaths: null, agent: true },
		[]
	);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'annotations-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		return (await client.listTools()).tools;
	} finally {
		await client.close();
		await server.close();
	}
}

describe('tool annotations', () => {
	it('declares every hint explicitly on every tool', async () => {
		const tools = await listedTools(true);
		expect(tools.map((t) => t.name).sort()).toEqual([...READ_TOOLS, ...WRITE_TOOLS].sort());
		for (const tool of tools) {
			expect(tool.title, tool.name).toBeTruthy();
			expect(Object.keys(tool.annotations ?? {}).sort(), tool.name).toEqual([
				'destructiveHint',
				'idempotentHint',
				'openWorldHint',
				'readOnlyHint'
			]);
			expect(tool.annotations?.openWorldHint, tool.name).toBe(false);
		}
	});

	it('marks read tools read-only and not destructive, and write tools destructive', async () => {
		const tools = new Map((await listedTools(true)).map((t) => [t.name, t.annotations]));
		for (const name of READ_TOOLS) {
			expect(tools.get(name), name).toMatchObject({ readOnlyHint: true, destructiveHint: false });
		}
		for (const name of WRITE_TOOLS) {
			expect(tools.get(name), name).toMatchObject({ readOnlyHint: false, destructiveHint: true });
		}
	});

	it('gives a read-only connection only the read tools', async () => {
		const names = (await listedTools(false)).map((t) => t.name).sort();
		expect(names).toEqual([...READ_TOOLS].sort());
	});
});

describe('repeated headings', () => {
	it('tells an assistant how to choose one, in the tools and the instructions', async () => {
		const tools = new Map((await listedTools(true)).map((t) => [t.name, t]));
		for (const name of ['read_note', 'edit_note']) {
			const section = tools.get(name)?.inputSchema.properties?.section as { description: string };
			expect(section.description, name).toContain("separated by ' > '");
		}
		expect(tools.get('read_note')?.description).toContain('the section value of each one');
		expect(tools.get('edit_note')?.description).toContain('needs its path as section');
		const userId = await createUser();
		expect(
			connectorInstructions({
				userId,
				connectionId: null,
				canWrite: true,
				folderPaths: null,
				agent: true
			})
		).toContain('section "2026-11-29 > Details"');
	});
});

describe('a change of a suspended account', () => {
	it('is refused by every write tool in the words of the endpoint, and changes nothing', async () => {
		const userId = await createUser();
		const agent = { ...siteScope(userId), agent: true };
		await notes.writeNote(siteScope(userId), 'Obra/Plano.md', 'x');
		await folderSharedWith(userId, 'Jardim');
		await db.insert(userSuspension).values({ userId });
		const calls: Record<(typeof WRITE_TOOLS)[number], Record<string, unknown>> = {
			write_note: { path: 'Obra/Nova.md', content: 'y' },
			edit_note: { path: 'Obra/Plano.md', operation: 'append', content: 'y' },
			move_note: { from: 'Obra/Plano.md', to: 'Plano.md' },
			delete_note: { path: 'Obra/Plano.md' },
			move_folder: { folder: '@Jardim', into: 'Obra' },
			delete_folder: { path: 'Obra', recursive: true }
		};
		for (const [tool, args] of Object.entries(calls)) {
			expect(await callTool(agent, tool, args), tool).toEqual({
				text: 'forbidden: This account is suspended. Its notes cannot be used now.',
				isError: true
			});
		}
		const left = await notes.listNotes(siteScope(userId));
		expect(left).toMatchObject([{ path: 'Obra/Plano.md', version: 1 }]);
	});
});
