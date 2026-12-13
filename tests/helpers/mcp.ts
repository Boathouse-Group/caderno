import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { buildMcpServer } from '#lib/server/mcp/server.ts';
import type { Scope } from '#lib/server/notes/scope.ts';

/** Calls a tool of the connector through a connected client, as an assistant would. */
export async function callTool(
	scope: Scope,
	name: string,
	args: Record<string, unknown>
): Promise<{ text: string; isError: boolean }> {
	const server = buildMcpServer(scope, []);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'tool-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		const r = await client.callTool({ name, arguments: args });
		return { text: (r.content as { text: string }[])[0].text, isError: r.isError === true };
	} finally {
		await client.close();
		await server.close();
	}
}

/** The scope of a connection that writes everywhere in its person's notebook. */
export const connectionScope = (userId: string, connectionId: string): Scope => ({
	userId,
	connectionId,
	canWrite: true,
	folderPaths: null,
	agent: true
});
