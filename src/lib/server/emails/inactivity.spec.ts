import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { createConnection, createNote } from '../../../../tests/helpers/notebook';
import { db } from '#lib/server/db/index.ts';
import { connection, emailIssue, emailLog } from '#lib/server/db/schema.ts';
import { runInactivityEmails } from './inactivity';
import { runIssues } from './issues';
import { marketingPaused, sendFlowEmail, setMarketingConsent, setReleasesConsent } from './send';

const DAY = 24 * 3600 * 1000;

async function queueNews(): Promise<void> {
	const text = { subject: 'PT news', body: 'Novidades.', button: null };
	await db
		.insert(emailIssue)
		.values({ list: 'news', content: { 'pt-pt': text, en: { ...text, subject: 'EN news' } } });
}
const now = new Date();
const daysAgo = (d: number, extraHours = 1) =>
	new Date(now.getTime() - d * DAY - extraHours * 3600_000);

async function keys(userId: string): Promise<string[]> {
	const rows = await db
		.select({ k: emailLog.emailId })
		.from(emailLog)
		.where(eq(emailLog.userId, userId));
	return rows.map((r) => r.k).sort();
}

describe('inactivity (flow E1 to E3)', () => {
	beforeEach(() => {
		sentMails.length = 0;
	});
	// An issue left open would go out in the ticks of other specs.
	afterEach(async () => {
		await db.delete(emailIssue);
	});

	it('after two quiet weeks, sends the three most recent notes', async () => {
		const userId = await createUser();
		await setMarketingConsent(userId, true);
		await createConnection(userId, daysAgo(14));
		for (const [i, name] of ['Velha', 'Média', 'Nova', 'Novíssima'].entries()) {
			await createNote(userId, `${name}.md`, name, [], new Date(now.getTime() - (10 - i) * DAY));
		}
		await runInactivityEmails(now);
		expect(await keys(userId)).toEqual(['E1']);
		const mail = sentMails.find((m) => m.to === `${userId}@example.test`)!;
		expect(mail.subject).toBe('Duas semanas sem o teu assistente');
		expect(mail.text).toContain('Nov%C3%ADssima');
		expect(mail.text).toContain('/notes/Nova.md');
		expect(mail.text).not.toContain('/notes/Velha.md');
		await runInactivityEmails(now);
		expect(await keys(userId)).toEqual(['E1']);
	});

	it('for one person, leaves everybody else alone', async () => {
		const [mine, other] = [await createUser(), await createUser()];
		for (const id of [mine, other]) {
			await setMarketingConsent(id, true);
			await createConnection(id, daysAgo(14));
		}
		await runInactivityEmails(now, mine);
		expect(await keys(mine)).toEqual(['E1']);
		expect(await keys(other)).toEqual([]);
	});

	it('goes on at 30 and 60 days, and starts again only after the assistant comes back', async () => {
		const userId = await createUser();
		await setMarketingConsent(userId, true);
		const c = await createConnection(userId, daysAgo(30));
		await runInactivityEmails(now);
		await db
			.update(connection)
			.set({ lastUsedAt: daysAgo(60) })
			.where(eq(connection.id, c));
		await runInactivityEmails(now);
		expect(await keys(userId)).toEqual(['E2', 'E3']);
		// The assistant came back: nothing while it is active.
		await db
			.update(connection)
			.set({ lastUsedAt: daysAgo(1) })
			.where(eq(connection.id, c));
		await runInactivityEmails(now);
		expect(await keys(userId)).toEqual(['E2', 'E3']);
	});

	it('after E3 stops every marketing email until the assistant is active again', async () => {
		const userId = await createUser();
		await setMarketingConsent(userId, true);
		const c = await createConnection(userId, daysAgo(60));
		await runInactivityEmails(now);
		expect(await keys(userId)).toEqual(['E3']);
		expect(await marketingPaused(userId)).toBe(true);

		// Marketing waits; service emails go on.
		expect(await sendFlowEmail(userId, 'A7', { key: 'A7:paused' })).toBe(false);
		expect(
			await sendFlowEmail(userId, 'C1', { key: 'C1:paused', params: { used: 1, max: 2 } })
		).toBe(true);
		await queueNews();
		await runIssues(now);
		const news = () =>
			sentMails.filter((m) => m.subject === 'PT news' && m.to === `${userId}@example.test`);
		expect(news()).toHaveLength(0);

		// The assistant is used after E3: marketing starts again, the open issue included.
		await db
			.update(connection)
			.set({ lastUsedAt: new Date(Date.now() + 1000) })
			.where(eq(connection.id, c));
		expect(await marketingPaused(userId)).toBe(false);
		expect(await sendFlowEmail(userId, 'A7', { key: 'A7:back' })).toBe(true);
		await runIssues(now);
		expect(news()).toHaveLength(1);
	});

	it('keeps sending the releases list during the marketing pause', async () => {
		const userId = await createUser();
		await setMarketingConsent(userId, true);
		await setReleasesConsent(userId, true);
		await createConnection(userId, daysAgo(60));
		await runInactivityEmails(now);
		expect(await marketingPaused(userId)).toBe(true);
		const content = () => ({
			subject: 'Versão nova',
			text: 'Texto',
			html: '<p>Texto</p>',
			action: { label: 'Abrir', url: 'https://example.test/notes' }
		});
		expect(await sendFlowEmail(userId, 'H2', { key: 'H2:pause-test', content })).toBe(true);

		// Decision 0049: an issue of the releases list reaches the person after E3, news does not.
		const text = { subject: 'PT release', body: 'Versão nova.', button: null };
		await db
			.insert(emailIssue)
			.values({ list: 'releases', content: { 'pt-pt': text, en: { ...text, subject: 'EN' } } });
		await queueNews();
		await runIssues(now);
		const mine = sentMails.filter((m) => m.to === `${userId}@example.test`);
		expect(mine.map((m) => m.subject)).toContain('PT release');
		expect(mine.map((m) => m.subject)).not.toContain('PT news');
		expect(await marketingPaused(userId)).toBe(true);
	});

	it('skips an email that is days late, and needs the marketing consent', async () => {
		const late = await createUser();
		await setMarketingConsent(late, true);
		await createConnection(late, daysAgo(20));
		const noConsent = await createUser();
		await createConnection(noConsent, daysAgo(14));
		await runInactivityEmails(now);
		expect(await keys(late)).toEqual([]);
		expect(await keys(noConsent)).toEqual([]);
	});
});
