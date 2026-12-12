import { expect, test } from './helpers/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createTokenInUi, signIn } from './helpers/flows';

/**
 * Today's assistants (Claude, ChatGPT) speak the 2025 protocol revisions. The official
 * v1 client must work against the endpoint: handshake, tools with their annotations,
 * a write and a read.
 */
test('a 2025-era MCP client (SDK v1) uses the connector', async ({ page, baseURL }) => {
	await signIn(page, `e2e-legacy-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Legacy client');

	const client = new Client({ name: 'legacy-client', version: '1.0.0' });
	await client.connect(
		new StreamableHTTPClientTransport(new URL('/mcp', baseURL), {
			requestInit: { headers: { Authorization: `Bearer ${token}` } }
		})
	);
	expect(client.getInstructions()).toContain('start_session');

	const { tools } = await client.listTools();
	expect(tools.length).toBe(14);
	for (const tool of tools) {
		expect(tool.title, tool.name).toBeTruthy();
		expect(typeof tool.annotations?.readOnlyHint, tool.name).toBe('boolean');
		expect(tool.annotations?.openWorldHint, tool.name).toBe(false);
		if (!tool.annotations?.readOnlyHint)
			expect(tool.annotations?.destructiveHint, tool.name).toBe(true);
	}

	await client.callTool({ name: 'write_note', arguments: { path: 'Legacy.md', content: 'hello' } });
	const read = await client.callTool({ name: 'read_note', arguments: { path: 'Legacy.md' } });
	expect(JSON.stringify(read.content)).toContain('hello');
	await client.close();
});
