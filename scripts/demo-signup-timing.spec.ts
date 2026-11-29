/**
 * Measures what the Demo folder adds to a sign-up, against the test database (decision 0112).
 * Skipped in the normal suite. Run it alone:
 *
 *   MEASURE_DEMO=1 pnpm exec vitest run --project server --silent=false scripts/demo-signup-timing.spec.ts
 *
 * It prints the database round trip, the parse of the folder's notes, the Demo folder written
 * for a new account, and a whole sign-up by code (`signInEmailOTP`, which runs the
 * account-creation hook) with and without the Demo, interleaved: the median, the 10th and 90th
 * percentiles and the statements sent. Each runs with the test plans and again with a storage
 * cap on every plan, as on the hosted service.
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createUser } from '../tests/helpers/users';

const probe = vi.hoisted(() => ({ queries: 0, withDemo: true }));

vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

// The same pool as the app's, counting every statement sent.
vi.mock('#lib/server/db/index.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/db/index.ts')>();
	const { default: postgres } = await import('postgres');
	const { drizzle } = await import('drizzle-orm/postgres-js');
	const { DATABASE_URL } = await import('$app/env/private');
	const schema = await import('#lib/server/db/schema.ts');
	const client = postgres(DATABASE_URL, {
		onnotice: () => {},
		debug: () => {
			probe.queries++;
		}
	});
	return { ...actual, db: drizzle(client, { schema }), closeDatabase: () => client.end() };
});

vi.mock('#lib/server/onboarding/demo.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/onboarding/demo.ts')>();
	return {
		...actual,
		createDemoFolder: (userId: string, locale: string) =>
			probe.withDemo ? actual.createDemoFolder(userId, locale) : Promise.resolve([])
	};
});

const { db } = await import('#lib/server/db/index.ts');
const { instance, note } = await import('#lib/server/db/schema.ts');
const { auth } = await import('#lib/server/auth.ts');
const { createSignInCode } = await import('#lib/server/sign-in/code.ts');
const { instanceState } = await import('#lib/server/instance/setup.ts');
const { createDemoFolder, demoNotes } = await import('#lib/server/onboarding/demo.ts');
const { plansConfig, setPlansConfigForTests } = await import('#lib/server/plans/config.ts');
const { analyzeNote } = await import('#lib/markdown/extract.ts');

const ROUND_TRIPS = 400;
const WARM_UP = 5;
const RUNS = 60;

interface Sample {
	ms: number;
	queries: number;
}

function quantile(sorted: number[], q: number): number {
	const i = (sorted.length - 1) * q;
	const lo = Math.floor(i);
	return sorted[lo] + (sorted[Math.ceil(i)] - sorted[lo]) * (i - lo);
}

function summary(label: string, samples: Sample[]): string {
	const ms = samples.map((s) => s.ms).sort((a, b) => a - b);
	const queries = samples.map((s) => s.queries).sort((a, b) => a - b);
	const f = (n: number) => n.toFixed(1);
	return `${label}: median ${f(quantile(ms, 0.5))} ms, p10 ${f(quantile(ms, 0.1))}, p90 ${f(quantile(ms, 0.9))} (n=${ms.length}), statements ${quantile(queries, 0.5)}`;
}

/** Times one call, then lets the work it left in the background finish. */
async function timed(run: () => unknown): Promise<Sample> {
	const before = probe.queries;
	const start = performance.now();
	await run();
	const sample = { ms: performance.now() - start, queries: probe.queries - before };
	await new Promise((resolve) => setTimeout(resolve, 30));
	return sample;
}

async function repeat(run: () => Promise<Sample>): Promise<Sample[]> {
	const samples: Sample[] = [];
	for (let i = 0; i < WARM_UP + RUNS; i++) {
		const sample = await run();
		if (i >= WARM_UP) samples.push(sample);
	}
	return samples;
}

/** A new account by the code in the sign-in email; only the code's check is timed. */
async function signUp(): Promise<Sample> {
	const email = `${randomUUID()}@example.test`;
	const otp = await createSignInCode(email);
	return timed(() => auth.api.signInEmailOTP({ body: { email, otp }, headers: new Headers() }));
}

describe.skipIf(!process.env.MEASURE_DEMO)('the Demo folder at sign-up', () => {
	beforeAll(async () => {
		await instanceState();
		await db.update(instance).set({ signups: 'open' });
	});
	afterAll(() => {
		probe.withDemo = true;
		setPlansConfigForTests(undefined);
	});

	it('costs what this prints', { timeout: 900_000 }, async () => {
		const lines: string[] = [];
		const trips: Sample[] = [];
		for (let i = 0; i < ROUND_TRIPS; i++) trips.push(await timed(() => db.execute(sql`select 1`)));
		lines.push(summary('round trip (select 1)', trips.slice(WARM_UP)));
		const notes = demoNotes('en');
		lines.push(
			summary(
				'parse of the 7 notes',
				await repeat(() => timed(() => notes.map((n) => analyzeNote(n.content, n.path))))
			)
		);

		const config = plansConfig()!;
		const capped = {
			...config,
			plans: Object.fromEntries(
				Object.entries(config.plans).map(([id, p]) => [id, { ...p, storageBytes: 1 << 30 }])
			)
		};
		let accounts = 0;
		for (const [label, plans] of [
			['test plans, no storage cap', config],
			['storage cap on', capped]
		] as const) {
			setPlansConfigForTests(plans);
			probe.withDemo = true;
			lines.push(`-- ${label}`);
			lines.push(
				summary(
					'createDemoFolder alone',
					await repeat(async () => {
						const userId = await createUser();
						return timed(() => createDemoFolder(userId, 'en'));
					})
				)
			);
			const withDemo: Sample[] = [];
			const withoutDemo: Sample[] = [];
			for (let i = 0; i < WARM_UP + RUNS; i++) {
				for (const variant of i % 2 === 0 ? [true, false] : [false, true]) {
					probe.withDemo = variant;
					const sample = await signUp();
					if (i >= WARM_UP) (variant ? withDemo : withoutDemo).push(sample);
				}
			}
			lines.push(summary('sign-up with the Demo', withDemo));
			lines.push(summary('sign-up without the Demo', withoutDemo));
			accounts += 2 * (WARM_UP + RUNS);
		}

		console.log(lines.join('\n'));
		const [{ n }] = await db
			.select({ n: sql<number>`count(*)`.mapWith(Number) })
			.from(note)
			.where(sql`${note.isDemo}`);
		// Every account the Demo was written for has the whole folder.
		expect(n).toBe(accounts * notes.length);
	});
});
