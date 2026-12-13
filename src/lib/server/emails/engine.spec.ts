import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { emailIssue, emailLog, userMilestone, userPlan } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import {
	REPARSE_BUDGET_MS,
	REPARSE_LOCK_ID,
	TEXT_WORDS_MIN_MS
} from '#lib/server/notes/reparse.ts';
import {
	EMAIL_TICK_LOCK_ID,
	emailPreferences,
	noteCountEmails,
	runEmailTick,
	runEmailTickLocked,
	sendFlowEmail,
	setMarketingConsent,
	unsubscribeByToken
} from './engine';

const weekly = vi.hoisted(() => ({ fail: false }));

// The weekly summary stands for any step of the tick that throws, such as a query the
// database does not support.
vi.mock('./weekly', async (importOriginal) => {
	const actual = await importOriginal<typeof import('./weekly')>();
	return {
		...actual,
		runWeeklySummary: (...args: Parameters<typeof actual.runWeeklySummary>) =>
			weekly.fail
				? Promise.reject(new Error('function regexp_count does not exist'))
				: actual.runWeeklySummary(...args)
	};
});

// The note metadata step stands still until the test lets it end.
const reparse = vi.hoisted(() => ({
	calls: 0,
	fills: 0,
	/** The fills in the order they ran, with the time each got. */
	budgets: [] as [fill: string, budgetMs: number | undefined][],
	hold: null as Promise<void> | null,
	started: () => {}
}));

vi.mock('#lib/server/notes/reparse.ts', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/server/notes/reparse.ts')>();
	return {
		...actual,
		reparsePendingNotes: async () => {
			reparse.calls++;
			reparse.started();
			if (reparse.hold) await reparse.hold;
			return { parsed: 0, cut: 0 };
		},
		fillTextWords: (opts: { budgetMs?: number }) => {
			reparse.budgets.push(['words', opts.budgetMs]);
			return Promise.resolve({ filled: 0, done: true });
		},
		fillStoredValues: (opts: { budgetMs?: number }) => {
			reparse.fills++;
			reparse.budgets.push(['values', opts.budgetMs]);
			return Promise.resolve({ filled: 0, cut: 0, done: true });
		}
	};
});

const sent = sentMails;

let userId: string;
const hours = (h: number) => new Date(Date.now() - h * 3600 * 1000);

beforeEach(async () => {
	sent.length = 0;
	userId = await createUser();
});
afterEach(async () => {
	setPlansConfigForTests(undefined);
	weekly.fail = false;
	vi.restoreAllMocks();
	await db.delete(emailIssue);
});

/** The keys of the emails a person got, in the order they were sent. */
async function keysOf(id: string): Promise<string[]> {
	const rows = await db
		.select({ k: emailLog.key })
		.from(emailLog)
		.where(eq(emailLog.userId, id))
		.orderBy(emailLog.sentAt);
	return rows.map((r) => r.k);
}
const keys = () => keysOf(userId);

describe('sending', () => {
	it('sends transactional emails always, once per key, in the person’s language', async () => {
		await emailPreferences(userId, { locale: 'pt-pt' });
		expect(await sendFlowEmail(userId, 'E4', { key: 'E4:x', params: { name: 'Claude' } })).toBe(
			true
		);
		expect(await sendFlowEmail(userId, 'E4', { key: 'E4:x', params: { name: 'Claude' } })).toBe(
			false
		);
		expect(sent).toHaveLength(1);
		expect(sent[0].subject).toBe('A ligação "Claude" foi revogada');
		expect(sent[0].text).toContain('Equipa Caderno');
		expect(sent[0].headers).toBeUndefined();
	});

	it('sends the first-steps emails (A1 to A4) as service messages, without consent', async () => {
		expect(await sendFlowEmail(userId, 'A1')).toBe(true);
		expect(sent[0].headers).toBeUndefined();
	});

	it('sends marketing emails only with consent, with an unsubscribe link that works', async () => {
		const a5 = { params: { path: 'Ideas.md' } };
		expect(await sendFlowEmail(userId, 'A5', a5)).toBe(false);
		await setMarketingConsent(userId, true);
		expect(await sendFlowEmail(userId, 'A5', a5)).toBe(true);
		expect(sent[0].headers).toMatchObject({
			'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
		});
		const token = (await emailPreferences(userId)).unsubscribeToken;
		expect(sent[0].text).toContain(`/email/unsubscribe/${token}`);
		expect(await unsubscribeByToken(token)).toBe(true);
		expect(await sendFlowEmail(userId, 'A6')).toBe(false);
	});
});

describe('timed emails (flow A)', () => {
	beforeEach(async () => {
		await setMarketingConsent(userId, true);
	});

	it('asks to connect after a day, and offers help after three, until an assistant connects', async () => {
		await db.insert(userMilestone).values({ userId, firstSignInAt: hours(30) });
		await runEmailTick();
		expect(await keys()).toEqual(['A2']);
		await db
			.update(userMilestone)
			.set({ firstSignInAt: hours(80) })
			.where(eq(userMilestone.userId, userId));
		await db
			.update(userMilestone)
			.set({ firstCallAt: new Date() })
			.where(eq(userMilestone.userId, userId));
		await runEmailTick();
		expect(await keys()).toEqual(['A2']);
	});

	it('suggests what to ask a day after connecting when no note came, and nudges the habit after A5', async () => {
		await db
			.insert(userMilestone)
			.values({ userId, firstSignInAt: hours(48), firstCallAt: hours(30) });
		await runEmailTick();
		expect(await keys()).toContain('A4');
		await db
			.update(userMilestone)
			.set({ firstAgentNoteAt: hours(130), firstAgentNotePath: 'a.md' })
			.where(eq(userMilestone.userId, userId));
		await db.insert(emailLog).values({ userId, emailId: 'A5', key: 'A5', sentAt: hours(125) });
		await runEmailTick();
		expect(await keys()).toContain('A6');
	});

	it('sends the last nudge at three weeks only to people who never activated', async () => {
		await db.insert(userMilestone).values({ userId, firstSignInAt: hours(600) });
		await runEmailTick();
		expect(await keys()).toEqual(expect.arrayContaining(['A2', 'A3', 'A9']));
		const other = await createUser();
		await setMarketingConsent(other, true);
		await db.insert(userMilestone).values({
			userId: other,
			firstSignInAt: hours(600),
			firstCallAt: hours(590),
			activatedAt: hours(580)
		});
		await runEmailTick();
		const otherKeys = (
			await db.select({ k: emailLog.key }).from(emailLog).where(eq(emailLog.userId, other))
		).map((r) => r.k);
		expect(otherKeys).not.toContain('A9');
		expect(otherKeys).toEqual(expect.arrayContaining(['A7', 'A8']));
	});
});

describe('plan emails (flow C)', () => {
	it('tells the owner at each threshold and at the limit, once each', async () => {
		await noteCountEmails(userId, 23, 30, [24, 28]);
		expect(sent).toHaveLength(0);
		await noteCountEmails(userId, 24, 30, [24, 28]);
		await noteCountEmails(userId, 25, 30, [24, 28]);
		await noteCountEmails(userId, 28, 30, [24, 28]);
		await noteCountEmails(userId, 30, 30, [24, 28]);
		expect(await keys()).toEqual(['C1', 'C2', 'C3']);
		expect(sent[2].subject).toContain('30');
	});

	it('sends C4 a week after the limit only when creations were refused', async () => {
		setPlansConfigForTests({
			defaultPlan: 'free',
			plans: {
				free: {
					notes: 3,
					notesPerAcceptedInvite: 0,
					notesMax: null,
					assistants: null,
					historyDays: null,
					sharedFolders: null,
					warnAtNotes: [],
					checkout: false
				}
			}
		});
		await db.insert(emailLog).values({ userId, emailId: 'C3', key: 'C3', sentAt: hours(200) });
		await db.insert(userPlan).values({ userId, plan: 'free', refusedCreates: 0 });
		await runEmailTick();
		expect(await keys()).not.toContain('C4');
		await db.update(userPlan).set({ refusedCreates: 4 }).where(eq(userPlan.userId, userId));
		await runEmailTick();
		expect(await keys()).toContain('C4');
		expect(sent.at(-1)?.subject).toContain('4');
	});
});

describe('one failing step', () => {
	it('is logged and the steps around it still run', async () => {
		weekly.fail = true;
		const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		await db.insert(userMilestone).values({ userId, firstSignInAt: hours(30) });
		const reader = await createUser();
		await setMarketingConsent(reader, true);
		await db.insert(emailIssue).values({
			list: 'news',
			content: {
				'pt-pt': { subject: 'Novidades do passo falhado', body: 'Texto', button: null },
				en: { subject: 'News', body: 'Text', button: null }
			}
		});
		await runEmailTick();
		// Before the failing step (flow A) and after it (issues).
		expect(await keys()).toEqual(['A2']);
		expect(sent.some((m) => m.subject === 'Novidades do passo falhado')).toBe(true);
		expect(error).toHaveBeenCalledWith(
			expect.objectContaining({ step: 'weekly summary' }),
			'email tick step failed'
		);
	});
});

describe('a tick for one person', () => {
	it('only acts on that account, and leaves issues alone', async () => {
		const other = await createUser();
		for (const id of [userId, other]) {
			await db.insert(userMilestone).values({ userId: id, firstSignInAt: hours(30) });
		}
		const reader = await createUser();
		await setMarketingConsent(reader, true);
		await db.insert(emailIssue).values({
			list: 'news',
			content: {
				'pt-pt': { subject: 'Novidades por pessoa', body: 'Texto', button: null },
				en: { subject: 'News', body: 'Text', button: null }
			}
		});
		await runEmailTick(new Date(), userId);
		expect(await keys()).toEqual(['A2']);
		expect(await keysOf(other)).toEqual([]);
		expect(sent.some((m) => m.subject === 'Novidades por pessoa')).toBe(false);
		await runEmailTick();
		expect(await keysOf(other)).toEqual(['A2']);
	});
});

describe('waiting for the tick lock', () => {
	it('uses no connection while waiting, gives up after the time, and runs when the lock is free', async () => {
		let release!: () => void;
		const held = new Promise<void>((resolve) => (release = resolve));
		let locked!: () => void;
		const isLocked = new Promise<void>((resolve) => (locked = resolve));
		// Another instance is in the middle of its tick.
		const holder = db.transaction(async (tx) => {
			await tx.execute(sql`select pg_advisory_xact_lock(${EMAIL_TICK_LOCK_ID})`);
			locked();
			await held;
		});
		await isLocked;
		try {
			const started = Date.now();
			const results = await Promise.all(
				Array.from({ length: 30 }, () => runEmailTickLocked(new Date(), { waitMs: 400 }))
			);
			expect(results.every((r) => r === null)).toBe(true);
			expect(Date.now() - started).toBeLessThan(5000);
			// The pool is not used up by the waiting callers.
			await db.execute(sql`select 1`);
			// Without a wait, a running tick means skipping at once.
			expect(await runEmailTickLocked(new Date())).toBeNull();
		} finally {
			release();
			await holder;
		}
		expect(typeof (await runEmailTickLocked(new Date(), { waitMs: 400 }))).toBe('number');
	});

	it('waits for a running tick to finish', async () => {
		let release!: () => void;
		const held = new Promise<void>((resolve) => (release = resolve));
		let locked!: () => void;
		const isLocked = new Promise<void>((resolve) => (locked = resolve));
		const holder = db.transaction(async (tx) => {
			await tx.execute(sql`select pg_advisory_xact_lock(${EMAIL_TICK_LOCK_ID})`);
			locked();
			await held;
		});
		await isLocked;
		const waiter = runEmailTickLocked(new Date(), { waitMs: 5000 });
		setTimeout(release, 250);
		await holder;
		expect(typeof (await waiter)).toBe('number');
	});
});

describe('the note metadata step', () => {
	beforeEach(() => {
		reparse.budgets = [];
	});
	afterEach(() => {
		reparse.hold = null;
		reparse.started = () => {};
	});

	it('fills the words of the text, then the other values, with the time left', async () => {
		await runEmailTickLocked(new Date(), { waitMs: 5000 });
		const [words, values] = reparse.budgets;
		expect(reparse.budgets.map(([fill]) => fill)).toEqual(['words', 'values']);
		expect(words[1]).toBeGreaterThan(REPARSE_BUDGET_MS - 1000);
		expect(words[1]).toBeLessThanOrEqual(REPARSE_BUDGET_MS);
		expect(values[1]).toBeLessThanOrEqual(words[1]!);
	});

	it('keeps a little time for the words of the text when the pending notes take it all', async () => {
		const clock = performance.now.bind(performance);
		let late = 0;
		vi.spyOn(performance, 'now').mockImplementation(() => clock() + late);
		reparse.started = () => (late = REPARSE_BUDGET_MS + 1000);
		await runEmailTickLocked(new Date(), { waitMs: 5000 });
		const [words, values] = reparse.budgets;
		expect(words).toEqual(['words', TEXT_WORDS_MIN_MS]);
		expect(values[0]).toBe('values');
		expect(values[1]).toBeLessThan(0);
	});

	it('runs after the tick has let go of its lock and its transaction, in a tick for everyone', async () => {
		let release!: () => void;
		reparse.hold = new Promise((resolve) => (release = resolve));
		const started = new Promise<void>((resolve) => (reparse.started = resolve));
		const calls = reparse.calls;
		const fills = reparse.fills;
		const tick = runEmailTickLocked(new Date(), { waitMs: 5000 });
		await started;
		// The fill of the plain texts and page metadata comes after the pending notes, in the same
		// pass.
		expect(reparse.fills).toBe(fills);
		expect(reparse.budgets).toEqual([]);
		try {
			// While the parses run, another instance can take the tick's lock.
			const [lock] = await db.transaction((tx) =>
				tx.execute<{ ok: boolean }>(
					sql`select pg_try_advisory_xact_lock(${EMAIL_TICK_LOCK_ID}) as ok`
				)
			);
			expect(lock.ok).toBe(true);
			// The job's own lock is held, so another instance's pass waits for its next tick.
			const [job] = await db.transaction((tx) =>
				tx.execute<{ ok: boolean }>(
					sql`select pg_try_advisory_xact_lock(${REPARSE_LOCK_ID}::int, 0) as ok`
				)
			);
			expect(job.ok).toBe(false);
		} finally {
			release();
		}
		expect(typeof (await tick)).toBe('number');
		expect(reparse.calls).toBe(calls + 1);
		expect(reparse.fills).toBe(fills + 1);
		// Not in a tick for one person, as retention.
		await runEmailTickLocked(new Date(), { userId, waitMs: 5000 });
		expect(reparse.calls).toBe(calls + 1);
		expect(reparse.fills).toBe(fills + 1);
	});
});
