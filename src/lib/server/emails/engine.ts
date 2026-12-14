import { and, eq, gte, isNotNull, isNull, lte, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { emailLog, note, share, userMilestone, userPlan } from '#lib/server/db/schema.ts';
import { runBillingTick } from '#lib/server/billing/subscription.ts';
import { logger } from '#lib/server/logger.ts';
import { plansConfig } from '#lib/server/plans/config.ts';
import { countNotes, getPlan } from '#lib/server/plans/plans.ts';
import {
	fillStoredValues,
	fillTextWords,
	REPARSE_BUDGET_MS,
	reparsePendingNotes,
	TEXT_WORDS_MIN_MS,
	withReparseLock
} from '#lib/server/notes/reparse.ts';
import { followRenames } from '#lib/server/sharing/owner-rename.ts';
import { pruneExpired } from '#lib/server/retention.ts';
import { closeEndedTrials } from '#lib/server/teams/trial.ts';
import { flowSettings, HOUR_MS, type EmailId } from './flows';
import { runInactivityEmails } from './inactivity';
import { runIssues } from './issues';
import { sendFlowEmail } from './send';
import { runTrialEmails } from './team-trial';
import { runWeeklySummary } from './weekly';

export {
	accountLocale,
	emailPreferences,
	sendFlowEmail,
	setEmailLocale,
	setMarketingConsent,
	setReleasesConsent,
	unsubscribeByToken,
	type EmailList
} from './send';

const hoursAgo = (now: Date, hours: number) => new Date(now.getTime() - hours * HOUR_MS);

/** Timed emails of flow A only look at people who started in the last 60 days. */
const RECENT_DAYS = 60;

function notSent(id: string) {
	return sql`not exists (select 1 from ${emailLog} l where l.user_id = ${userMilestone.userId} and l.key = ${id})`;
}

async function candidates(where: ReturnType<typeof and>, userId?: string): Promise<string[]> {
	const rows = await db
		.select({ id: userMilestone.userId })
		.from(userMilestone)
		.where(and(where, userId ? eq(userMilestone.userId, userId) : undefined));
	return rows.map((r) => r.id);
}

/** Runs one step of the tick. A step that fails is logged and the others still run. */
async function step(name: string, run: () => Promise<number>): Promise<number> {
	try {
		return await run();
	} catch (err) {
		logger.error({ err, step: name }, 'email tick step failed');
		return 0;
	}
}

/**
 * One pass over the timed emails, as if it were `now`. Returns how many were sent. With
 * `userId` (the development tool, with a time of its own choosing) it only acts on that
 * person: their own emails and subscription, and the teams they administer. Issues are
 * left out, since they go to many people. A step that throws does not stop the others.
 */
export async function runEmailTick(now = new Date(), userId?: string): Promise<number> {
	let sent = 0;
	sent += await step('flow A', () => runFlowA(now, userId));
	sent += await step('C4', () => runC4(now, userId));
	// Trials that ended get their time stamp and audit event first, so flow F sees them.
	await step('close ended trials', async () => closeEndedTrials(now, undefined, userId));
	sent += await step('team trial', () => runTrialEmails(now, userId));
	sent += await step('billing', () => runBillingTick(now, userId));
	sent += await step('inactivity', () => runInactivityEmails(now, userId));
	sent += await step('weekly summary', () => runWeeklySummary(now, userId));
	if (!userId) sent += await step('issues', () => runIssues(now));
	// Not a person's own rows, so never in a tick for one person (whose moment may be in the future).
	if (!userId) {
		await step('retention', async () => {
			const pruned = await pruneExpired(now);
			if (Object.values(pruned).some((n) => n > 0)) {
				logger.debug({ pruned }, 'expired rows deleted');
			}
			return 0;
		});
	}
	return sent;
}

/** A pass of `reparsePendingNotes` under way in this process. */
let reparsing: Promise<void> | null = null;

/**
 * The notes whose metadata is pending (decision 0138), then, with the time left, the search words
 * (decision 0154), the plain text and the page metadata of older notes (decisions 0146 and 0148),
 * after a tick of the whole instance and outside its transaction: the parses take up to
 * `REPARSE_BUDGET_MS` and more, and no connection stays open in a transaction meanwhile. One pass
 * at a time in a process, and under `withReparseLock` one in all processes: a process whose tick
 * comes while another process's pass runs skips its own.
 */
function reparseAfterTick(now: Date): Promise<void> {
	reparsing ??= step('note metadata', async () => {
		await withReparseLock(async () => {
			const started = performance.now();
			const left = () => REPARSE_BUDGET_MS - (performance.now() - started);
			const r = await reparsePendingNotes(now);
			if (r.parsed > 0 || r.cut > 0) logger.debug(r, 'pending note metadata parsed');
			// Slow pending notes can take all the time, tick after tick; the words need a little.
			const w = await fillTextWords({ budgetMs: Math.max(left(), TEXT_WORDS_MIN_MS) });
			if (w.filled > 0) logger.debug(w, 'note text words filled');
			const f = await fillStoredValues({ now, budgetMs: left() });
			if (f.filled > 0 || f.cut > 0) logger.debug(f, 'note plain texts and page metadata filled');
		});
		return 0;
	})
		.then(() => undefined)
		.finally(() => (reparsing = null));
	return reparsing;
}

async function runFlowA(now: Date, userId?: string): Promise<number> {
	const s = flowSettings();
	const recent = gte(userMilestone.firstSignInAt, hoursAgo(now, RECENT_DAYS * 24));
	const due = (id: EmailId) => lte(userMilestone.firstSignInAt, hoursAgo(now, s.delayHours(id)));
	const hasSkill = sql`exists (select 1 from ${note} n where n.owner_id = ${userMilestone.userId} and n.deleted_at is null and n.is_template = false and n.path ~ '(^|/)Skills/[^/]+$')`;
	const sharesSomething = sql`exists (select 1 from ${share} sh where sh.owner_id = ${userMilestone.userId})`;
	const sentBefore = (id: string, hours: number) =>
		sql`exists (select 1 from ${emailLog} l where l.user_id = ${userMilestone.userId} and l.key = ${id} and l.sent_at <= ${hoursAgo(now, hours).toISOString()})`;

	const rules: [EmailId, ReturnType<typeof and>][] = [
		// The welcome email, sent here and not in the sign-up request; only for accounts the
		// sign-up marked, so an account from before never gets it from the tick.
		[
			'A1',
			and(
				recent,
				isNotNull(userMilestone.welcomeDueAt),
				lte(userMilestone.welcomeDueAt, now),
				notSent('A1')
			)
		],
		['A2', and(recent, due('A2'), isNull(userMilestone.firstCallAt), notSent('A2'))],
		['A3', and(recent, due('A3'), isNull(userMilestone.firstCallAt), notSent('A3'))],
		[
			'A4',
			and(
				recent,
				isNotNull(userMilestone.firstCallAt),
				lte(userMilestone.firstCallAt, hoursAgo(now, s.delayHours('A4'))),
				isNull(userMilestone.firstAgentNoteAt),
				notSent('A4')
			)
		],
		[
			'A6',
			and(
				recent,
				sentBefore('A5', s.delayHours('A6')),
				isNull(userMilestone.habitAt),
				notSent('A6')
			)
		],
		[
			'A7',
			and(
				recent,
				due('A7'),
				isNotNull(userMilestone.activatedAt),
				sql`not ${hasSkill}`,
				notSent('A7')
			)
		],
		[
			'A8',
			and(
				recent,
				due('A8'),
				isNotNull(userMilestone.activatedAt),
				sql`not ${sharesSomething}`,
				notSent('A8')
			)
		],
		['A9', and(recent, due('A9'), isNull(userMilestone.activatedAt), notSent('A9'))]
	];

	let sent = 0;
	for (const [id, where] of rules) {
		if (!s.enabled(id)) continue;
		for (const candidate of await candidates(where, userId)) {
			if (await sendFlowEmail(candidate, id)) sent++;
		}
	}
	return sent;
}

/** C4: a week after the note limit was reached, still on the default plan, and writes were refused. */
async function runC4(now: Date, userId?: string): Promise<number> {
	const config = plansConfig();
	if (!config || !flowSettings().enabled('C4')) return 0;
	const rows = await db
		.select({ userId: emailLog.userId, refused: userPlan.refusedCreates })
		.from(emailLog)
		.innerJoin(userPlan, eq(userPlan.userId, emailLog.userId))
		.where(
			and(
				eq(emailLog.key, 'C3'),
				lte(emailLog.sentAt, hoursAgo(now, flowSettings().delayHours('C4'))),
				eq(userPlan.plan, config.defaultPlan),
				sql`${userPlan.refusedCreates} > 0`,
				sql`not exists (select 1 from ${emailLog} l where l.user_id = ${emailLog.userId} and l.key = 'C4')`,
				userId ? eq(emailLog.userId, userId) : undefined
			)
		);
	let sent = 0;
	for (const r of rows) {
		if (await sendFlowEmail(r.userId, 'C4', { params: { count: r.refused } })) sent++;
	}
	return sent;
}

/** After a note is created: the plan emails C1–C3 when the owner passes a threshold or the limit. */
export async function afterNoteCreated(ownerId: string): Promise<void> {
	const plan = await getPlan(ownerId);
	if (!plan || plan.noteLimit === null) return;
	await noteCountEmails(
		ownerId,
		await countNotes(ownerId),
		plan.noteLimit,
		plan.limits.warnAtNotes
	);
}

/** C1–C3: after a note is created, tell the owner when they pass a threshold or the limit. */
export async function noteCountEmails(
	ownerId: string,
	used: number,
	limit: number,
	warnAt: number[]
): Promise<void> {
	const [first, second] = [...warnAt].sort((a, b) => a - b);
	if (used >= limit) await sendFlowEmail(ownerId, 'C3', { params: { max: limit } });
	else if (second !== undefined && used >= second)
		await sendFlowEmail(ownerId, 'C2', { params: { used, max: limit } });
	else if (first !== undefined && used >= first)
		await sendFlowEmail(ownerId, 'C1', { params: { used, max: limit } });
}

export const EMAIL_TICK_LOCK_ID = 7_100_401;

const LOCK_POLL_MS = 100;

/** Callers that may wait for the lock at once; the next ones are refused at once. */
const MAX_WAITING = 3;
let waiting = 0;

/**
 * Runs one tick under a PostgreSQL transaction-level advisory lock, so one instance sends at
 * a time. The lock holder keeps one pooled connection for the whole tick and the lock is
 * released at commit, so none can leak to another connection. Returns null when a tick is
 * already running. With `waitMs` (the development tool) it tries again every 100 ms for up
 * to that long; a waiting caller holds no connection between tries, so waiting can never use
 * up the pool that the running tick needs. With `userId` the tick only acts on that person.
 */
export async function runEmailTickLocked(
	now = new Date(),
	opts: { waitMs?: number; userId?: string } = {}
): Promise<number | null> {
	const attempt = async () => {
		const sent = await db.transaction(async (tx) => {
			const [lock] = await tx.execute<{ ok: boolean }>(
				sql`select pg_try_advisory_xact_lock(${EMAIL_TICK_LOCK_ID}) as ok`
			);
			if (!lock?.ok) return null;
			return runEmailTick(now, opts.userId);
		});
		// Only the process whose tick ran, and only in a tick for everyone, as retention.
		if (sent !== null && !opts.userId) {
			await step('names of shares', () => followRenames());
			await reparseAfterTick(now);
		}
		return sent;
	};
	const first = await attempt();
	if (first !== null || !opts.waitMs || waiting >= MAX_WAITING) return first;
	waiting++;
	try {
		const deadline = Date.now() + opts.waitMs;
		while (Date.now() < deadline) {
			await new Promise((resolve) => setTimeout(resolve, LOCK_POLL_MS));
			const sent = await attempt();
			if (sent !== null) return sent;
		}
		return null;
	} finally {
		waiting--;
	}
}

let timer: ReturnType<typeof setInterval> | null = null;

/** The ticks the timer started that have not finished. */
const ticksRunning = new Set<Promise<void>>();

/** Runs the timed emails every few seconds in this process. */
export function startEmailScheduler(): void {
	if (timer) return;
	timer = setInterval(() => {
		const tick: Promise<void> = runEmailTickLocked()
			.then((sent) => {
				if (sent) logger.info({ sent }, 'lifecycle emails sent');
			})
			.catch((err: unknown) => logger.error({ err }, 'email tick failed'))
			.finally(() => ticksRunning.delete(tick));
		ticksRunning.add(tick);
	}, flowSettings().tickSeconds * 1000);
}

/** How long a stop waits for the ticks that are still running before it gives up on them. */
export const TICK_STOP_WAIT_MS = 3000;

/**
 * Stops the timed emails in this process; resolves once a tick already running has finished, or
 * after `TICK_STOP_WAIT_MS` when one does not, so a stuck tick cannot hold up the shutdown.
 */
export async function stopEmailScheduler(): Promise<void> {
	if (timer) clearInterval(timer);
	timer = null;
	if (ticksRunning.size === 0) return;
	let giveUp: ReturnType<typeof setTimeout> | undefined;
	const stuck = new Promise<true>((resolve) => {
		giveUp = setTimeout(resolve, TICK_STOP_WAIT_MS, true);
		giveUp.unref();
	});
	const gaveUp = await Promise.race([Promise.all(ticksRunning).then(() => false), stuck]);
	clearTimeout(giveUp);
	if (gaveUp) logger.warn({ ticks: ticksRunning.size }, 'email tick still running at shutdown');
}

/** Whether the timed emails run in this process. */
export function emailSchedulerRunning(): boolean {
	return timer !== null;
}
