import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { betterAuthRules, betterAuthStorage, consume, enforce, RateLimitError } from './limiter';
import { DEFAULT_RATE_LIMITS, effectiveRules, type RateLimitName, type RateRule } from './rules';

const key = () => `test:${randomUUID()}`;

/** Moves a key's window into the past, as if `seconds` had gone by. */
async function age(k: string, seconds: number): Promise<void> {
	await db.execute(
		sql`update rate_limit set reset_at = reset_at - make_interval(secs => ${seconds}) where key = ${k}`
	);
}

describe('the rate limiter', () => {
	it('allows max requests per window, then refuses with the time left', async () => {
		const k = key();
		const rule = { max: 3, window: 60 };
		for (let i = 0; i < 3; i++) expect((await consume(k, rule)).allowed).toBe(true);
		const refused = await consume(k, rule);
		expect(refused.allowed).toBe(false);
		expect(refused.retryAfter).toBeGreaterThan(50);
		expect(refused.retryAfter).toBeLessThanOrEqual(60);
		await age(k, 61);
		expect((await consume(k, rule)).allowed).toBe(true);
	});

	it('counts in the database, so requests at the same moment never all pass', async () => {
		const k = key();
		const rule = { max: 5, window: 60 };
		const decisions = await Promise.all(Array.from({ length: 20 }, () => consume(k, rule)));
		expect(decisions.filter((d) => d.allowed)).toHaveLength(5);
	});

	it('keeps a key locked for the lockout after the last refused attempt', async () => {
		const k = key();
		const rule = { max: 2, window: 60, lockout: 600 };
		await consume(k, rule);
		await consume(k, rule);
		const locked = await consume(k, rule);
		expect(locked.allowed).toBe(false);
		expect(locked.retryAfter).toBeGreaterThan(590);
		// The window alone would have ended; the lockout has not.
		await age(k, 120);
		expect((await consume(k, rule)).allowed).toBe(false);
	});

	it('checks every named limit and refuses when any is over', async () => {
		const rules = {
			...DEFAULT_RATE_LIMITS,
			signin_ip: { max: 10, window: 60 },
			signin_email: { max: 1, window: 60 }
		} as Record<RateLimitName, RateRule>;
		const ip = randomUUID();
		await enforce(
			[
				['signin_ip', ip],
				['signin_email', 'Ana@Example.test']
			],
			rules
		);
		// Addresses are compared without case.
		await expect(
			enforce(
				[
					['signin_ip', ip],
					['signin_email', 'ana@example.test']
				],
				rules
			)
		).rejects.toBeInstanceOf(RateLimitError);
		// Another address from the same client is still fine.
		await enforce(
			[
				['signin_ip', ip],
				['signin_email', `${randomUUID()}@example.test`]
			],
			rules
		);
		// Off: nothing is counted or refused.
		for (let i = 0; i < 10; i++) await enforce([['signin_email', 'ana@example.test']], null);
	});

	it('keeps the tries at a sign-in code per address even when limits are off', async () => {
		const address = `${randomUUID()}@example.test`;
		const { max } = DEFAULT_RATE_LIMITS.signin_code_email;
		for (let i = 0; i < max; i++) await enforce([['signin_code_email', address]], null);
		await expect(enforce([['signin_code_email', address]], null)).rejects.toBeInstanceOf(
			RateLimitError
		);
		// Whoever types, the address is the same: another client's tries count too.
		await expect(
			enforce(
				[
					['signin_code_ip', randomUUID()],
					['signin_code_email', address.toUpperCase()]
				],
				null
			)
		).rejects.toBeInstanceOf(RateLimitError);
		// The other limits stay off, so a request that checks only them passes.
		const client = randomUUID();
		for (let i = 0; i < DEFAULT_RATE_LIMITS.signin_code_ip.max + 1; i++) {
			await enforce([['signin_code_ip', client]], null);
		}
	});

	it('serves Better Auth’s limiter from the same table', async () => {
		const k = `127.0.0.1|/sign-in/${randomUUID()}`;
		expect(await betterAuthStorage.consume(k, { max: 1, window: 10 })).toEqual({
			allowed: true,
			retryAfter: null
		});
		const refused = await betterAuthStorage.consume(k, { max: 1, window: 10 });
		expect(refused.allowed).toBe(false);
		expect(refused.retryAfter).toBeGreaterThan(0);
	});
});

describe('Better Auth’s rules', () => {
	it('loosen the server-to-server OAuth endpoints and leave discovery unlimited', () => {
		const rules = betterAuthRules(effectiveRules(undefined));
		expect(rules['/oauth2/token']).toEqual({ max: 600, window: 60 });
		expect(rules['/magic-link/verify']).toEqual({ max: 120, window: 60 });
		expect(rules['/.well-known/*']).toBe(false);
		expect(betterAuthRules(null)).toEqual({ '/.well-known/*': false });
	});
});

describe('the configured rules', () => {
	it('are the defaults with overrides, or off', () => {
		expect(effectiveRules(undefined)).toEqual(DEFAULT_RATE_LIMITS);
		expect(effectiveRules('off')).toBeNull();
		expect(effectiveRules({ mcp_connection: { max: 5, window: 1 } })?.mcp_connection).toEqual({
			max: 5,
			window: 1
		});
		expect(() => effectiveRules({ signin_mail: { max: 1, window: 1 } })).toThrow(
			'unknown limit "signin_mail"'
		);
	});
});
