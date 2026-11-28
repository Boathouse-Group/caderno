import { sql } from 'drizzle-orm';
import { RATE_LIMITS } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { rateLimit } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import {
	ALWAYS_ON_LIMITS,
	BETTER_AUTH_PATHS,
	DEFAULT_RATE_LIMITS,
	effectiveRules,
	type RateLimitName,
	type RateRule
} from './rules';

/** The rules in force, or null when RATE_LIMITS is `off`. */
export const rateRules = effectiveRules(RATE_LIMITS);

export interface Decision {
	allowed: boolean;
	/** Seconds until the key is allowed again, when refused. */
	retryAfter: number;
}

/** A request over a limit. Pages answer with a short "too many requests" message. */
export class RateLimitError extends Error {
	constructor(
		readonly limit: string,
		readonly retryAfter: number
	) {
		super(`Too many requests (${limit}). Try again in ${retryAfter} seconds.`);
	}
}

/** One delete of expired rows for about every this many requests. */
const PRUNE_EVERY = 200;

/**
 * Counts one request for `key` and says whether it is within `rule`. A single statement
 * against PostgreSQL, so every instance of the app shares the same counters and two
 * requests at the same moment never both take the last place.
 */
export async function consume(key: string, rule: RateRule): Promise<Decision> {
	const lockout = rule.lockout ?? 0;
	const rows = await db.execute<{ count: number; retry: number }>(sql`
		insert into ${rateLimit} as r (key, count, reset_at)
		values (${key}, 1, now() + make_interval(secs => ${rule.window}))
		on conflict (key) do update set
			count = case when r.reset_at <= now() then 1 else r.count + 1 end,
			reset_at = case
				when r.reset_at <= now() then now() + make_interval(secs => ${rule.window})
				when r.count + 1 > ${rule.max} and ${lockout} > 0
					then greatest(r.reset_at, now() + make_interval(secs => ${lockout}))
				else r.reset_at
			end
		returning count, ceil(extract(epoch from (reset_at - now())))::int as retry`);
	if (Math.random() * PRUNE_EVERY < 1) {
		db.execute(sql`delete from ${rateLimit} where reset_at < now() - interval '1 hour'`).catch(
			(err: unknown) => logger.warn({ err }, 'rate limit rows not pruned')
		);
	}
	const [row] = [...rows];
	return { allowed: row.count <= rule.max, retryAfter: Math.max(1, row.retry) };
}

/**
 * Counts a request against each named limit for its subject (an address, an email, a user
 * id) and throws RateLimitError when any of them is over. Every limit is counted, so a
 * refused request still uses up its place in the others. When limits are off, only the
 * ALWAYS_ON_LIMITS are counted, with their default values.
 */
export async function enforce(
	checks: [name: RateLimitName, subject: string][],
	rules: Record<RateLimitName, RateRule> | null = rateRules
): Promise<void> {
	const counted = rules ? checks : checks.filter(([name]) => ALWAYS_ON_LIMITS.includes(name));
	const table = rules ?? DEFAULT_RATE_LIMITS;
	let refused: RateLimitError | null = null;
	for (const [name, subject] of counted) {
		const decision = await consume(`${name}:${subject.toLowerCase()}`, table[name]);
		if (!decision.allowed && (!refused || decision.retryAfter > refused.retryAfter)) {
			refused = new RateLimitError(name, decision.retryAfter);
		}
	}
	if (refused) {
		logger.info({ limit: refused.limit }, 'request over a rate limit');
		throw refused;
	}
}

/**
 * Better Auth's rules for the paths where its defaults do not fit (rules.ts), and no limit
 * on the discovery documents, which are the same for everyone.
 */
export function betterAuthRules(
	rules: Record<RateLimitName, RateRule> | null = rateRules
): Record<string, { window: number; max: number } | false> {
	const custom: Record<string, { window: number; max: number } | false> = {
		'/.well-known/*': false
	};
	if (!rules) return custom;
	for (const [path, name] of Object.entries(BETTER_AUTH_PATHS)) {
		custom[path] = { window: rules[name].window, max: rules[name].max };
	}
	return custom;
}

/** Better Auth's own limiter on the same table (its routes, keyed by client address and path). */
export const betterAuthStorage = {
	consume: (key: string, rule: { window: number; max: number }) =>
		consume(`auth:${key}`, rule).then((d) => ({
			allowed: d.allowed,
			retryAfter: d.allowed ? null : d.retryAfter
		}))
};
