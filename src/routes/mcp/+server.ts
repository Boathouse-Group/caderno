import { requireMcpAuth } from '@better-auth/mcp';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { auth, mcpResource } from '#lib/server/auth.ts';
import { API_TOKEN_PREFIX, scopeForApiToken, scopeForConnection } from '#lib/server/connections.ts';
import { logger } from '#lib/server/logger.ts';
import { isSuspended } from '#lib/server/admin/suspension.ts';
import { buildMcpServer } from '#lib/server/mcp/server.ts';
import { listSkills } from '#lib/server/skills/skills.ts';
import { mountsForScope } from '#lib/server/sharing/sharing.ts';
import type { Scope } from '#lib/server/notes/scope.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import type { RequestHandler } from './$types';

const mcp = createMcpHandler(
	async ({ authInfo }) => {
		const scope = authInfo?.extra?.scope as Scope | undefined;
		if (!scope) throw new Error('MCP request without a resolved scope');
		const [skills, mounts] = await Promise.all([listSkills(scope), mountsForScope(scope)]);
		return buildMcpServer(scope, skills, mounts);
	},
	{ onerror: (err) => logger.warn({ err }, 'mcp request rejected') }
);

/** Counts the request against its connection's limit; a refusal is a JSON-RPC error with 429. */
async function overLimit(scope: Scope): Promise<Response | null> {
	if (!scope.connectionId) return null;
	try {
		await enforce([['mcp_connection', scope.connectionId]]);
		return null;
	} catch (err) {
		if (!(err instanceof RateLimitError)) throw err;
		return Response.json(
			{
				jsonrpc: '2.0',
				id: null,
				error: { code: -32029, message: 'Too many requests. Try again in a few minutes.' }
			},
			{ status: 429, headers: { 'Retry-After': String(err.retryAfter) } }
		);
	}
}

/** A suspended account: every request of its connections and tokens is refused, reads too. */
async function suspended(scope: Scope): Promise<Response | null> {
	if (!(await isSuspended(scope.userId))) return null;
	return Response.json(
		{
			jsonrpc: '2.0',
			id: null,
			error: { code: -32003, message: 'This account is suspended. Its notes cannot be used now.' }
		},
		{ status: 403 }
	);
}

function unauthorized(message: string): Response {
	return Response.json(
		{ jsonrpc: '2.0', id: null, error: { code: -32001, message } },
		{
			status: 401,
			headers: {
				'WWW-Authenticate': `Bearer error="invalid_token", error_description="${message}"`
			}
		}
	);
}

const protectedHandler = requireMcpAuth(
	auth,
	async (request, claims) => {
		const connectionId = typeof claims.cid === 'string' ? claims.cid : null;
		const clientId = typeof claims.azp === 'string' ? claims.azp : '';
		const scope = connectionId ? await scopeForConnection(connectionId, clientId) : null;
		if (!scope) return unauthorized('This connection was revoked or does not exist');
		const refused = await suspended(scope);
		if (refused) return refused;
		const limited = await overLimit(scope);
		if (limited) return limited;
		return mcp.fetch(request, {
			authInfo: {
				token: '',
				clientId,
				scopes: typeof claims.scope === 'string' ? claims.scope.split(' ') : [],
				expiresAt: typeof claims.exp === 'number' ? claims.exp : undefined,
				resource: new URL(mcpResource),
				extra: { scope }
			}
		});
	},
	{ resource: mcpResource }
);

/** API tokens (for agents without OAuth) are checked here; everything else is an OAuth JWT. */
async function handleApiToken(request: Request, token: string): Promise<Response> {
	const scope = await scopeForApiToken(token);
	if (!scope) return unauthorized('This API token was revoked or does not exist');
	const refused = await suspended(scope);
	if (refused) return refused;
	const limited = await overLimit(scope);
	if (limited) return limited;
	return mcp.fetch(request, {
		authInfo: { token: '', clientId: 'api-token', scopes: [], extra: { scope } }
	});
}

const handle: RequestHandler = ({ request }) => {
	const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
	if (bearer?.startsWith(API_TOKEN_PREFIX)) return handleApiToken(request, bearer);
	return protectedHandler(request);
};

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
