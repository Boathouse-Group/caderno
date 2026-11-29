import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { userSuspension } from '#lib/server/db/schema.ts';
import { isIconPath } from '#lib/icons.ts';

/** The page a suspended person sees instead of the site. */
export const SUSPENDED_PAGE = '/suspended';

/** The one check every path asks: the site's request hook and the MCP endpoint. */
export async function isSuspended(
	userId: string,
	q: Pick<typeof db, 'select'> = db
): Promise<boolean> {
	const [row] = await q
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
		path.startsWith('/email/unsubscribe/') ||
		path === '/manifest.webmanifest' ||
		path === '/privacidade' ||
		path === '/termos' ||
		isIconPath(path) ||
		AUTH_ROUTES_OPEN.includes(path)
	);
}

export type SuspendedAnswer = 'pass' | 'notice' | 'forbidden';

/**
 * What a request of a suspended person gets: the paths above pass; Better Auth's routes and
 * the MCP endpoint are refused with 403; every other request, a page, its data or a form
 * post (enhanced or not), leads to the notice, which the hook throws as a redirect so
 * SvelteKit answers in the form the request expects.
 */
export function suspendedAnswer(request: { path: string; method: string }): SuspendedAnswer {
	if (stillOpen(request.path)) return 'pass';
	if (request.path.startsWith('/api/') || request.path === '/mcp') return 'forbidden';
	return 'notice';
}

/** The 403 answer for a suspended person's request to Better Auth or the MCP endpoint. */
export function suspendedForbidden(): Response {
	return Response.json({ error: 'account_suspended' }, { status: 403 });
}
