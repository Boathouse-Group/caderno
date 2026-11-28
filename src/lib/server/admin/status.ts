import { and, count, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { dev } from '$app/env';
import { APP_VERSION } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { connection, note, operationRun, session, user } from '#lib/server/db/schema.ts';
import { recentEmailFailures } from '#lib/server/emails/failures.ts';
import { logger } from '#lib/server/logger.ts';
import { TEAM_OWNER_ID_PREFIX } from '#lib/server/teams/state.ts';

const DAY = 86_400_000;

/** The version the Admin tab shows: the image's commit, "dev" under `pnpm dev`, else null. */
export function appVersion(): string | null {
	return APP_VERSION?.trim() || (dev ? 'dev' : null);
}

export interface InstanceStatus {
	version: string | null;
	database: { up: boolean; bytes: number | null };
	lastDump: { at: Date; bytes: number | null } | null;
	emailFailures: Awaited<ReturnType<typeof recentEmailFailures>>;
	counts: {
		accounts: number;
		notes: number;
		storageBytes: number;
		connections: number;
		activeAccounts: number;
	} | null;
}

/** Days an account counts as active after its last session use or assistant call. */
export const ACTIVE_DAYS = 7;

const people = sql`${user.id} not like ${`${TEAM_OWNER_ID_PREFIX}%`}`;

async function counts(now: Date): Promise<NonNullable<InstanceStatus['counts']>> {
	const since = new Date(now.getTime() - ACTIVE_DAYS * DAY).toISOString();
	const [[accounts], [notes], [storage], [connections], [active]] = await Promise.all([
		db.select({ n: count() }).from(user).where(people),
		db.select({ n: count() }).from(note).where(isNull(note.deletedAt)),
		db.select({ n: sql<number>`coalesce(sum(${note.sizeBytes}), 0)`.mapWith(Number) }).from(note),
		db.select({ n: count() }).from(connection).where(eq(connection.status, 'active')),
		db
			.select({ n: count() })
			.from(user)
			.where(
				and(
					people,
					or(
						sql`exists (select 1 from ${session} s where s.user_id = ${user.id} and s.updated_at > ${since})`,
						sql`exists (select 1 from ${connection} c where c.user_id = ${user.id} and c.last_used_at > ${since} and c.status <> 'revoked')`
					)
				)
			)
	]);
	return {
		accounts: accounts.n,
		notes: notes.n,
		storageBytes: storage.n,
		connections: connections.n,
		activeAccounts: active.n
	};
}

export async function instanceStatus(now = new Date()): Promise<InstanceStatus> {
	const version = appVersion();
	try {
		const [size] = await db.execute<{ bytes: string }>(
			sql`select pg_database_size(current_database())::text as bytes`
		);
		const [dump] = await db
			.select({ at: operationRun.finishedAt, bytes: operationRun.bytes })
			.from(operationRun)
			.where(eq(operationRun.kind, 'db_dump'))
			.orderBy(desc(operationRun.finishedAt))
			.limit(1);
		return {
			version,
			database: { up: true, bytes: size ? Number(size.bytes) : null },
			lastDump: dump ?? null,
			emailFailures: await recentEmailFailures(),
			counts: await counts(now)
		};
	} catch (err) {
		logger.error({ err }, 'admin status: the database did not answer');
		return {
			version,
			database: { up: false, bytes: null },
			lastDump: null,
			emailFailures: [],
			counts: null
		};
	}
}
