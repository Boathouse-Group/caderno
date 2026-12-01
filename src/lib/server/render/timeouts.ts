import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { APP_VERSION } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { renderTimeout } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { RenderNoTimeLeft, RenderTimeout } from './pool.ts';

/**
 * How long a text that ran out of time shows as plain text at once (decision 0145). Short: a
 * time-out depends on the load of that moment, and the text gets a worker again after it.
 */
export const TIMEOUT_MEMORY_SECONDS = 5 * 60;

/** The release of the running renderer: a release that changes the renderer starts afresh. */
const RELEASE = APP_VERSION?.trim() ?? '';

/**
 * The key of `content` for `person` in `release`. The person is in the hash, so a row is found
 * only by that person's own request: whether another person's text ran out of time never shows.
 */
export function timeoutKey(person: string, content: string, release = RELEASE): string {
	return createHash('sha256')
		.update(release)
		.update('\0')
		.update(person)
		.update('\0')
		.update(content)
		.digest('hex');
}

/**
 * Which of `contents` ran out of time for `person` in the last few minutes, in one query. When
 * the query fails, none did: the page renders them.
 */
export async function ranOutOfTimeAmong(person: string, contents: string[]): Promise<boolean[]> {
	if (contents.length === 0) return [];
	const keys = contents.map((content) => timeoutKey(person, content));
	try {
		const rows = await db.execute<{ key: string }>(
			sql`select key from ${renderTimeout} where key in ${keys} and expires_at > now()`
		);
		const found = new Set([...rows].map((row) => row.key));
		return keys.map((key) => found.has(key));
	} catch (err) {
		logger.warn({ err }, 'render time-outs not read');
		return keys.map(() => false);
	}
}

/** Whether `content` ran out of time for `person` in the last few minutes. */
export async function ranOutOfTimeRecently(person: string, content: string): Promise<boolean> {
	return (await ranOutOfTimeAmong(person, [content]))[0];
}

/**
 * Remembers that `content` ran out of time for `person`. A failure is logged and changes
 * nothing for the page.
 */
export async function rememberTimeout(person: string, content: string): Promise<void> {
	try {
		await db.execute(sql`
			insert into ${renderTimeout} (key, expires_at)
			values (${timeoutKey(person, content)}, now() + make_interval(secs => ${TIMEOUT_MEMORY_SECONDS}))
			on conflict (key) do update set expires_at = excluded.expires_at`);
	} catch (err) {
		logger.warn({ err }, 'render time-out not remembered');
	}
}

/**
 * Whether `err` says a job of the text itself ran out of its time in a worker; a page whose
 * time was spent before the job started (`RenderNoTimeLeft`) says nothing about the text.
 */
export function ranOutOfTime(err: unknown): boolean {
	return err instanceof RenderTimeout && !(err instanceof RenderNoTimeLeft);
}
