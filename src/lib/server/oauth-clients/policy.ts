import { count, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { oauthClient } from '#lib/server/db/schema.ts';
import { maySignIn } from '#lib/server/sign-in/rules.ts';

/**
 * Better Auth's routes that manage the OAuth clients of a signed-in person. They answer 404
 * over HTTP (`disabledPaths`); the settings page reaches them through `auth.api`, inside
 * our own form actions with their cross-site check.
 */
export const CLIENT_MANAGEMENT_PATHS = [
	'/oauth2/create-client',
	'/oauth2/get-client',
	'/oauth2/get-clients',
	'/oauth2/update-client',
	'/oauth2/client/rotate-secret',
	'/oauth2/delete-client'
];

/** Manual clients one person may keep at once, against scripted abuse; not a plan limit. */
export const MANUAL_CLIENTS_MAX = 20;

type ClientAction =
	| 'create'
	| 'read'
	| 'update'
	| 'delete'
	| 'list'
	| 'rotate'
	| 'configure-client-credentials-scopes';

/** Clients a person owns: the manual clients they created in the settings. */
export async function countOwnClients(userId: string): Promise<number> {
	const [row] = await db
		.select({ n: count() })
		.from(oauthClient)
		.where(eq(oauthClient.userId, userId));
	return row.n;
}

/**
 * Better Auth's `clientPrivileges`: who may do what with OAuth clients. A real person (never
 * the account of a team space) may create a client up to the cap, and list, read, rotate and
 * delete clients; Better Auth then checks that the client is theirs. Nobody may change a
 * client's metadata or give it client-credentials scopes.
 */
export async function clientPrivileges(context: {
	action: ClientAction;
	user?: { id: string };
}): Promise<boolean> {
	const userId = context.user?.id;
	if (!userId || !maySignIn(userId)) return false;
	switch (context.action) {
		case 'create':
			return (await countOwnClients(userId)) < MANUAL_CLIENTS_MAX;
		case 'read':
		case 'list':
		case 'rotate':
		case 'delete':
			return true;
		default:
			return false;
	}
}

const GRANTS_WITH_RESOURCE = new Set(['authorization_code', 'refresh_token']);

/**
 * The token request with the MCP resource filled in when the client left `resource` out
 * (RFC 8707). The app protects one resource, so a missing one can only mean it; without
 * this the token carries no audience and `/mcp` refuses it. Decision 0055.
 */
export function withDefaultResource(
	body: Record<string, unknown> | undefined,
	resource: string
): Record<string, unknown> | null {
	if (!body || !GRANTS_WITH_RESOURCE.has(String(body.grant_type))) return null;
	const given = body.resource;
	const missing =
		given === undefined ||
		given === null ||
		given === '' ||
		(Array.isArray(given) && !given.length);
	return missing ? { ...body, resource } : null;
}
