import { eq, like } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { failingMail, sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { emailIssue, emailLog, emailPreference } from '#lib/server/db/schema.ts';
import { setFlowSettingsForTests } from './flows';
import { MAX_ATTEMPTS, runIssues } from './issues';
import {
	emailPreferences,
	setEmailLocale,
	setMarketingConsent,
	setReleasesConsent,
	unsubscribeByToken
} from './send';

const text = (subject: string) => ({
	subject,
	body: `## ${subject}\n\nUma linha com **negrito**.`,
	button: { label: 'Ler', url: '/notes' }
});

async function queue(list: 'news' | 'releases') {
	const [row] = await db
		.insert(emailIssue)
		.values({
			list,
			content: { 'pt-pt': text(`PT ${list}`), en: { ...text(`EN ${list}`), button: null } }
		})
		.returning();
	return row.id;
}

const mailsTo = (userId: string) => sentMails.filter((m) => m.to === `${userId}@example.test`);

describe('issues of the opt-in lists (flow H)', () => {
	beforeEach(async () => {
		sentMails.length = 0;
		await db.delete(emailIssue);
	});
	// Issues left open would go out in the ticks of other specs.
	afterEach(async () => {
		failingMail.clear();
		setFlowSettingsForTests(undefined);
		await db.delete(emailIssue);
	});

	it('sends news to people with the marketing consent, once, in their language', async () => {
		const pt = await createUser();
		await setMarketingConsent(pt, true);
		const en = await createUser();
		await setMarketingConsent(en, true);
		await setEmailLocale(en, 'en');
		const releasesOnly = await createUser();
		await setReleasesConsent(releasesOnly, true);
		const id = await queue('news');

		await runIssues();
		await runIssues();
		expect(mailsTo(pt).map((m) => m.subject)).toEqual(['PT news']);
		expect(mailsTo(en).map((m) => m.subject)).toEqual(['EN news']);
		expect(mailsTo(releasesOnly)).toHaveLength(0);
		const [mail] = mailsTo(pt);
		expect(mail.text).toContain('Ler: http');
		expect(mailsTo(en)[0].text).toContain('Open the notebook: http');
		expect(mail.headers).toMatchObject({ 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' });
		const [row] = await db.select().from(emailIssue).where(eq(emailIssue.id, id));
		expect(row.completedAt).not.toBeNull();
		expect(row.sent).toBeGreaterThanOrEqual(2);
	});

	it('sends releases and security notices only to their own opt-in, which unsubscribes on its own', async () => {
		const both = await createUser();
		await setMarketingConsent(both, true);
		await setReleasesConsent(both, true);
		const marketingOnly = await createUser();
		await setMarketingConsent(marketingOnly, true);
		await queue('releases');
		await runIssues();
		expect(mailsTo(marketingOnly)).toHaveLength(0);
		const [mail] = mailsTo(both);
		expect(mail.subject).toBe('PT releases');
		const token = (await emailPreferences(both)).unsubscribeToken;
		expect(mail.text).toContain(`/email/unsubscribe/${token}?list=releases`);
		expect(mail.text).toContain('Deixar de receber avisos de versões e de segurança');

		expect(await unsubscribeByToken(token, 'releases')).toBe(true);
		const [prefs] = await db.select().from(emailPreference).where(eq(emailPreference.userId, both));
		expect(prefs).toMatchObject({ releases: false, marketing: true });
	});

	it('takes the audience from the list of the issue, whatever the config says about the category', async () => {
		expect(() => setFlowSettingsForTests({ categories: { H1: 'transactional' } })).toThrow('H1');
		expect(() => setFlowSettingsForTests({ categories: { H2: 'marketing' } })).toThrow('H2');
		const nobody = await createUser();
		const subscriber = await createUser();
		await setMarketingConsent(subscriber, true);
		await queue('news');
		await runIssues();
		expect(mailsTo(nobody)).toHaveLength(0);
		expect(mailsTo(subscriber)).toHaveLength(1);
	});

	it('does not let an issue of a disabled list take a slot', async () => {
		setFlowSettingsForTests({ disabled: ['H2'] });
		const stuck: string[] = [];
		for (let i = 0; i < 6; i++) stuck.push(await queue('releases'));
		const reader = await createUser();
		await setMarketingConsent(reader, true);
		await setReleasesConsent(reader, true);
		const news = await queue('news');
		// A second pass finds nobody left and closes the issue.
		await runIssues();
		await runIssues();
		expect(mailsTo(reader).map((m) => m.subject)).toEqual(['PT news']);
		const [done] = await db.select().from(emailIssue).where(eq(emailIssue.id, news));
		expect(done.completedAt).not.toBeNull();
		const rows = await db.select().from(emailIssue).where(eq(emailIssue.list, 'releases'));
		expect(rows).toHaveLength(6);
		expect(rows.every((r) => r.completedAt === null && r.sent === 0)).toBe(true);

		// Turned on again, the oldest ones go.
		setFlowSettingsForTests(undefined);
		await runIssues();
		expect(mailsTo(reader).map((m) => m.subject)).toContain('PT releases');
	});

	it('gives up on a recipient that keeps failing, so the issue completes and the others are served', async () => {
		const good = await createUser();
		await setMarketingConsent(good, true);
		const bad = await createUser();
		await setMarketingConsent(bad, true);
		failingMail.add(`${bad}@example.test`);
		const id = await queue('news');
		const failures = async () =>
			(
				await db
					.select()
					.from(emailLog)
					.where(like(emailLog.key, `H1:${id}:failed:%`))
			).filter((r) => r.userId === bad).length;
		const completed = async () =>
			(await db.select().from(emailIssue).where(eq(emailIssue.id, id)))[0].completedAt;

		const start = Date.now();
		const minute = 60_000;
		await runIssues(new Date(start));
		expect(mailsTo(good)).toHaveLength(1);
		expect(await failures()).toBe(1);
		// Inside the retry delay nothing is tried again, and the issue stays open.
		await runIssues(new Date(start + minute));
		expect(await failures()).toBe(1);
		expect(await completed()).toBeNull();

		for (let attempt = 2; attempt <= MAX_ATTEMPTS; attempt++) {
			await runIssues(new Date(start + (attempt - 1) * 11 * minute));
			expect(await failures()).toBe(attempt);
		}
		expect(await completed()).toBeNull();
		// After the last attempt the next pass finds nobody left and closes the issue.
		await runIssues(new Date(start + MAX_ATTEMPTS * 11 * minute));
		expect(await completed()).not.toBeNull();
		expect(await failures()).toBe(MAX_ATTEMPTS);
		expect(mailsTo(bad)).toHaveLength(0);
		expect(mailsTo(good)).toHaveLength(1);
	});

	it('sends a button that leaves the app to the notebook instead', async () => {
		const reader = await createUser();
		await setMarketingConsent(reader, true);
		await db.insert(emailIssue).values({
			list: 'news',
			content: {
				'pt-pt': { ...text('x'), button: { label: 'Ir', url: '//evil.example/x' } },
				en: { ...text('x'), button: null }
			}
		});
		await runIssues();
		const [mail] = mailsTo(reader);
		expect(mail.text).toContain('Abrir o caderno: http');
		expect(mail.text).toContain('/notes');
		expect(mail.text).not.toContain('evil.example');
	});
});
