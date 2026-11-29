import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { userSuspension } from '#lib/server/db/schema.ts';
import { isIconPath } from '#lib/icons.ts';

/** The page a suspended person sees instead of the site. */
export const SUSPENDED_PAGE = '/suspended';

/** The one check every path asks: the site's request hook and the MCP endpoint. */
export async function isSuspended(userId: string): Promise<boolean> {
	const [row] = await db
		.select({ id: userSuspension.userId })
		.from(userSuspension)
		.where(eq(userSuspension.userId, userId))
		.limit(1);
	return row !== undefined;
}

/**
 * Better Auth's routes a suspended person still uses: reading and ending the session and
 * signing in again. Everything else there (passkeys, OAuth consent, account changes) is a write.
 */
const AUTH_ROUTES_OPEN = [
	'/api/auth/get-session',
	'/api/auth/sign-out',
	'/api/auth/magic-link/verify',
	'/api/auth/passkey/generate-authenticate-options',
	'/api/auth/passkey/verify-authentication'
];

/** Pages and files a suspended person still reaches: the notice, the export, signing out. */
function stillOpen(path: string): boolean {
	return (
		path === SUSPENDED_PAGE ||
		path.startsWith(`${SUSPENDED_PAGE}/`) ||
		path === '/export/notebook.zip' ||
		path.startsWith('/export/note/') ||
		path === '/logout' ||
		path === '/locale' ||
		path === '/healthz' ||
		path === '/erros' ||
		path.startsWith('/eventos/') ||
		path === '/manifest.webmanifest' ||
		path === '/privacidade' ||
		path === '/termos' ||
		isIconPath(path) ||
		AUTH_ROUTES_OPEN.includes(path)
	);
}

export type SuspendedAnswer = 'pass' | 'notice' | 'forbidden';

/**
 * What a request of a suspended person gets: the paths above pass; any other page leads to
 * the notice; every other request, a write above all, is refused with 403.
 */
export function suspendedAnswer(request: { path: string; method: string }): SuspendedAnswer {
	if (stillOpen(request.path)) return 'pass';
	const reading = request.method === 'GET' || request.method === 'HEAD';
	if (reading && !request.path.startsWith('/api/') && request.path !== '/mcp') return 'notice';
	return 'forbidden';
}

/** The response for a suspended person's request, or null when it goes on. */
export function suspendedResponse(request: { path: string; method: string }): Response | null {
	const answer = suspendedAnswer(request);
	if (answer === 'pass') return null;
	if (answer === 'notice') {
		return new Response(null, { status: 303, headers: { location: SUSPENDED_PAGE } });
	}
	return Response.json({ error: 'account_suspended' }, { status: 403 });
}
