/**
 * Flow H: issues written by people for two opt-in lists, news (H1, the marketing consent)
 * and releases and security notices (H2, their own opt-in). `scripts/send-issue.ts` queues
 * an issue in `email_issue`; every scheduler tick sends a batch until everyone on the list
 * has it, once each. Nothing here writes content.
 */
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ORIGIN } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { emailIssue, emailLog, type EmailIssueText } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { plainText } from '#lib/markdown/plain.ts';
import { renderNote } from '#lib/markdown/render.ts';
import { rendererWords } from '#lib/markdown/words.ts';
import { isSafeButtonUrl } from '../../../../scripts/issue-file.ts';
import { flowSettings, type EmailId } from './flows';
import {
	absoluteUrl,
	marketingPausedSql,
	sendFlowEmailResult,
	text,
	type Locale,
	type WrittenContent
} from './send';

export const ISSUE_LISTS = ['news', 'releases'] as const;
export type IssueList = (typeof ISSUE_LISTS)[number];

/** People served per issue and tick, in random order so a send that keeps failing blocks nobody. */
const BATCH = 200;

/** Unfinished issues served per tick: the oldest first. */
const SLOTS = 5;

/** A recipient whose send failed this many times is given up on, so one issue cannot stay open for ever. */
export const MAX_ATTEMPTS = 5;

/** A failed recipient is tried again after this long, so a short outage does not use up the attempts. */
const RETRY_MS = 10 * 60 * 1000;

export function issueEmailId(list: string): EmailId {
	return list === 'releases' ? 'H2' : 'H1';
}

/** The lists whose email id is on; an issue of a disabled list waits without taking a slot. */
function enabledLists(): IssueList[] {
	return ISSUE_LISTS.filter((list) => flowSettings().enabled(issueEmailId(list)));
}

function written(issue: EmailIssueText, locale: Locale): WrittenContent {
	const fallback = { label: text('email_issue_action', {}, locale), url: '/notes' };
	// The button was checked when the issue was queued; the row could still have been written by hand.
	const button =
		issue.button && isSafeButtonUrl(issue.button.url, ORIGIN) ? issue.button : fallback;
	return {
		subject: issue.subject,
		text: issue.body.trim(),
		// The company writes the issues; an email has no Content-Security-Policy to keep.
		html: renderNote(issue.body, {
			flavour: 'document',
			resolveLink: () => null,
			images: 'keep',
			words: rendererWords()
		}),
		preheader: plainText(issue.body).split('\n')[0] || undefined,
		action: { label: button.label || fallback.label, url: absoluteUrl(button.url) }
	};
}

/**
 * The people of a list: news needs the marketing consent and leaves out people in the
 * marketing pause after E3 (they get the issue if it is still open when their assistant is
 * back); releases needs its own opt-in.
 */
function audience(list: IssueList) {
	return list === 'releases'
		? sql`join email_preference p on p.user_id = u.id and p.releases`
		: sql`join email_preference p on p.user_id = u.id and p.marketing and not ${marketingPausedSql(sql`u.id`)}`;
}

/** Sends a batch of every unfinished issue. Returns how many emails went. */
export async function runIssues(now = new Date()): Promise<number> {
	const lists = enabledLists();
	if (lists.length === 0) return 0;
	const issues = await db
		.select()
		.from(emailIssue)
		.where(and(isNull(emailIssue.completedAt), inArray(emailIssue.list, lists)))
		.orderBy(asc(emailIssue.createdAt))
		.limit(SLOTS);
	let total = 0;
	for (const issue of issues) {
		const list = issue.list as IssueList;
		const id = issueEmailId(list);
		const key = `${id}:${issue.id}`;
		// Failed attempts are rows of the email log with this prefix, one per attempt.
		const failedPrefix = `${key}:failed:`;
		const people = await db.execute<{ id: string; failures: number; last_failed: Date | null }>(sql`
			select u.id, f.failures, f.last_failed
			from "user" u ${audience(list)}
			left join lateral (
				select count(*)::int as failures, max(l.sent_at) as last_failed
				from email_log l
				where l.user_id = u.id and starts_with(l.key, ${failedPrefix})
			) f on true
			where u.id not like 'team\\_%'
				and f.failures < ${MAX_ATTEMPTS}
				and not exists (select 1 from email_log l where l.user_id = u.id and l.key = ${key})
			order by random()
			limit ${BATCH}`);
		if (people.length === 0) {
			await db.update(emailIssue).set({ completedAt: now }).where(eq(emailIssue.id, issue.id));
			continue;
		}
		const content = (locale: Locale) => written(issue.content[locale], locale);
		let sent = 0;
		for (const p of people) {
			if (p.last_failed && now.getTime() - new Date(p.last_failed).getTime() < RETRY_MS) continue;
			const result = await sendFlowEmailResult(p.id, id, { key, content });
			if (result === 'sent') sent++;
			if (result !== 'failed') continue;
			await db
				.insert(emailLog)
				.values({ userId: p.id, emailId: id, key: `${failedPrefix}${randomUUID()}`, sentAt: now });
			if (p.failures + 1 >= MAX_ATTEMPTS) {
				logger.warn({ issue: issue.id, userId: p.id }, 'issue: giving up on a recipient');
			}
		}
		await db
			.update(emailIssue)
			.set({ sent: sql`${emailIssue.sent} + ${sent}` })
			.where(eq(emailIssue.id, issue.id));
		total += sent;
	}
	return total;
}
