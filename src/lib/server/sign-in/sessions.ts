import { and, eq, gt, inArray, ne } from 'drizzle-orm';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { session } from '#lib/server/db/schema.ts';

/**
 * Ends every other session of the signed-in person through Better Auth's
 * `revokeOtherSessions`; the session of these headers stays. Sessions live only in the
 * database, so an ended one is refused at its next request. Returns how many ended.
 */
export async function endOtherSessions(
	headers: Headers,
	current: { id: string; userId: string }
): Promise<number> {
	// Better Auth ends the other sessions that have not expired; an expired one is refused anyway.
	const others = await db
		.select({ id: session.id })
		.from(session)
		.where(
			and(
				eq(session.userId, current.userId),
				ne(session.id, current.id),
				gt(session.expiresAt, new Date())
			)
		);
	await auth.api.revokeOtherSessions({ headers });
	if (others.length === 0) return 0;
	const left = await db
		.select({ id: session.id })
		.from(session)
		.where(
			inArray(
				session.id,
				others.map((s) => s.id)
			)
		);
	return others.length - left.length;
}
