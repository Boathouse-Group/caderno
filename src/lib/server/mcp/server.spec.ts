import { describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUser } from '../../../../tests/helpers/users';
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
