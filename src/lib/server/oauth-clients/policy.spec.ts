import { describe, expect, it } from 'vitest';
import { withDefaultResource } from './policy';

const MCP = 'https://notebook.example/mcp';

describe('the default resource of a token request', () => {
	it('fills in the MCP resource when a code or refresh token comes without one', () => {
		for (const grant_type of ['authorization_code', 'refresh_token']) {
			for (const resource of [undefined, null, '', []]) {
				expect(withDefaultResource({ grant_type, code: 'c', resource }, MCP)).toEqual({
					grant_type,
					code: 'c',
					resource: MCP
				});
			}
		}
	});

	it('leaves a resource the client sent as it is, for Better Auth to check', () => {
		for (const resource of [MCP, 'https://other.example/api', [MCP]]) {
			expect(withDefaultResource({ grant_type: 'authorization_code', resource }, MCP)).toBeNull();
		}
	});

	it('leaves other grants and empty bodies alone', () => {
		expect(withDefaultResource({ grant_type: 'client_credentials' }, MCP)).toBeNull();
		expect(withDefaultResource({}, MCP)).toBeNull();
		expect(withDefaultResource(undefined, MCP)).toBeNull();
	});
});
