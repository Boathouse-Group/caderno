import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { loadEnv } from 'vite';
import { expect, test, type Page } from './helpers/test';
import { nextWeeklySlot } from '../../src/lib/server/emails/schedule';
import { createTokenInUi, signUp, startTeamTrial } from './helpers/flows';
import { sql } from './helpers/database';
import { firstLink, waitForEmail } from './helpers/mailpit';
import { connectWithToken } from './helpers/mcp-client';

/**
 * One email of each lifecycle flow built in the third milestone, read from the development
 * MailPit: D (a failed payment, the free plan on day 14, the cancellation), E (inactivity),
 * F (the team trial), H (an issue of the releases list sent with the script) and B (the
 * weekly summary). Time moves through the database and the development-only scheduler
 * endpoint, which runs the timed emails at a chosen moment.
 */

async function tick(page: Page, at?: Date): Promise<void> {
	const res = await page.request.post('/dev/email-tick', {
		data: at ? { at: at.toISOString() } : {}
	});
	expect(res.ok()).toBe(true);
}

const userOf = `(select id from "user" where email = $1)`;

test('paid plan: a failed payment, the free plan on day 14, and the cancellation (flow D)', async ({
	page
}) => {
	const email = `e2e-billing-${Date.now()}@example.test`;
	await signUp(page, email);
	const checkout = async () => {
		await page.goto('/settings/plan', { waitUntil: 'networkidle' });
		await page.getByTestId('open-checkout').click();
		await page.locator('input[name="name"]').fill('Ana Teste');
		await page.getByTestId('checkout-submit').click();
		await expect(page.getByTestId('plan-card')).toContainText('Personal');
		await expect(page.getByTestId('billing')).toContainText('Billed monthly');
	};

	await test.step('the development tool makes the renewal fail; the day-0 email goes', async () => {
		await checkout();
		await page.getByTestId('dev-fail-payment').click();
		await expect(page.getByTestId('billing-retry')).toBeVisible();
		await tick(page);
		const mail = await waitForEmail(email, 30_000, new Set(), (s) =>
			s.includes('Your payment did not go through')
		);
		expect(mail.text).toContain('Nothing is deleted');
		expect(firstLink(mail.text, '/settings/plan')).toBeTruthy();
	});

	await test.step('on day 14 the notebook moves to the free plan, nothing deleted', async () => {
		await sql(
			`update subscription set payment_failed_at = now() - interval '14 days 1 hour' where user_id = ${userOf}`,
			[email]
		);
		await tick(page);
		const mail = await waitForEmail(email, 30_000, new Set(), (s) =>
			s.includes('Your notebook is on the free plan')
		);
		expect(mail.text).toContain('Nothing was deleted');
		await page.goto('/settings/plan', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('plan-card')).toContainText('Free');
	});

	await test.step('cancelling asks one question, offers a pause, and confirms by email', async () => {
		await checkout();
		await page.getByTestId('plan-cancel').click();
		await expect(page).toHaveURL(/\/settings\/plan\/cancel/);
		await expect(page.getByTestId('cancel-pause')).toBeVisible();
		await expect(page.getByTestId('cancel-annual')).toBeVisible();
		await page.locator('input[name="reason"][value="not_using"]').check({ force: true });
		await page.getByTestId('cancel-confirm').click();
		await expect(page).toHaveURL(/\/settings\/plan$/);
		await expect(page.getByTestId('billing')).toContainText('Cancelled');
		await expect(page.getByTestId('plan-card')).toContainText('Personal');
		const mail = await waitForEmail(email, 30_000, new Set(), (s) =>
			s.includes('Your plan is cancelled')
		);
		expect(firstLink(mail.text, '/settings/data')).toBeTruthy();
		const [row] = await sql<{ cancel_reason: string }>(
			`select cancel_reason from subscription where user_id = ${userOf}`,
			[email]
		);
		expect(row.cancel_reason).toBe('not_using');
	});

	await test.step('a paused subscription can be cancelled from the plan page', async () => {
		await sql(
			`update subscription set status = 'paused', cancel_at_period_end = false, cancelled_at = null,
				paused_until = now() + interval '30 days' where user_id = ${userOf}`,
			[email]
		);
		await sql(`update user_plan set plan = 'free' where user_id = ${userOf}`, [email]);
		await page.goto('/settings/plan', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('billing')).toContainText('Paused until');
		await page.getByTestId('plan-cancel').click();
		await expect(page).toHaveURL(/\/settings\/plan\/cancel/);
		await expect(page.getByTestId('cancel-pause')).toHaveCount(0);
		await page.locator('input[name="reason"][value="too_expensive"]').check({ force: true });
		await page.getByTestId('cancel-confirm').click();
		await expect(page).toHaveURL(/\/settings\/plan$/);
		await expect(page.getByTestId('billing')).toHaveCount(0);
		await expect(page.getByTestId('plan-cancel')).toHaveCount(0);
		const [row] = await sql<{ status: string; cancel_reason: string }>(
			`select status, cancel_reason from subscription where user_id = ${userOf}`,
			[email]
		);
		expect(row).toMatchObject({ status: 'ended', cancel_reason: 'too_expensive' });
	});

	await test.step('someone on the free plan cannot cancel by posting the form', async () => {
		const res = await page.request.post('/settings/plan/cancel?/cancel', {
			form: { reason: 'other' },
			maxRedirects: 0,
			headers: { origin: new URL(page.url()).origin }
		});
		expect(res.status()).toBeLessThan(400);
		const [row] = await sql<{ cancel_reason: string }>(
			`select cancel_reason from subscription where user_id = ${userOf}`,
			[email]
		);
		expect(row.cancel_reason).toBe('too_expensive');
	});
});

test('a pause: seven days before it ends, a service email says the plan comes back (D10)', async ({
	page
}) => {
	const email = `e2e-pause-${Date.now()}@example.test`;
	// Without the marketing consent: the notice is a service email.
	await signUp(page, email);
	await page.goto('/settings/plan', { waitUntil: 'networkidle' });
	await page.getByTestId('open-checkout').click();
	await page.locator('input[name="name"]').fill('Ana Teste');
	await page.getByTestId('checkout-submit').click();
	await expect(page.getByTestId('billing')).toContainText('Billed monthly');
	await page.getByTestId('plan-cancel').click();
	await page.locator('select[name="months"]').selectOption('1');
	await page.getByTestId('cancel-pause').click();
	await expect(page).toHaveURL(/\/settings\/plan$/);

	// The paid period ends: the pause starts.
	await sql(
		`update subscription set period_end = now() - interval '1 hour' where user_id = ${userOf}`,
		[email]
	);
	await tick(page);
	await page.goto('/settings/plan', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('billing')).toContainText('Paused until');

	// Seven days before the pause ends.
	await sql(
		`update subscription set paused_until = now() + interval '7 days' - interval '1 hour' where user_id = ${userOf}`,
		[email]
	);
	await tick(page);
	const mail = await waitForEmail(email, 30_000, new Set(), (s) =>
		s.startsWith('Your plan comes back on')
	);
	expect(mail.text).toContain('Personal');
	expect(firstLink(mail.text, '/settings/plan')).toBeTruthy();
	expect(mail.text).not.toContain('/email/unsubscribe/');
});

test('two weeks without the assistant: the three most recent notes (flow E)', async ({
	page,
	baseURL
}) => {
	const email = `e2e-quiet-${Date.now()}@example.test`;
	await signUp(page, email, { marketing: true });
	const client = await connectWithToken(
		new URL('/mcp', baseURL),
		await createTokenInUi(page, 'Quiet assistant')
	);
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Projects/Garden.md', content: '# Garden' }
	});
	await client.close();
	await sql(
		`update connection set last_used_at = now() - interval '14 days 1 hour' where user_id = ${userOf}`,
		[email]
	);
	await tick(page);
	const mail = await waitForEmail(email, 30_000, new Set(), (s) =>
		s.includes('Two weeks without your assistant')
	);
	expect(mail.text).toContain('/notes/Projects/Garden.md');
	expect(mail.text).toContain('/email/unsubscribe/');
});

test('team trial: pending invitations on day 1 (flow F)', async ({ page }) => {
	const stamp = Date.now();
	const email = `e2e-trial-admin-${stamp}@example.test`;
	const teamName = `Trial ${stamp}`;
	await signUp(page, email);
	await startTeamTrial(page, teamName);
	await page
		.locator('form[action="?/invite"] input[name="email"]')
		.fill(`e2e-trial-invitee-${stamp}@example.test`);
	await page.getByTestId('team-invite-submit').click();
	await expect(page.getByTestId('team-pending')).toBeVisible();
	// The trial of config/plans.e2e.json, 21 days, moved 25 hours back.
	await sql(
		`update team set trial_started_at = now() - interval '25 hours',
			trial_ends_at = now() - interval '25 hours' + interval '21 days' where name = $1`,
		[teamName]
	);
	await tick(page);
	const mail = await waitForEmail(email, 30_000, new Set(), (s) =>
		s.includes('Invitations not accepted yet: 1')
	);
	expect(mail.text).toContain(teamName);
	expect(firstLink(mail.text, '/settings/team')).toBeTruthy();
});

test('an issue of the releases list, sent with the script, and its own unsubscribe (flow H)', async ({
	page
}, testInfo) => {
	const stamp = Date.now();
	const email = `e2e-releases-${stamp}@example.test`;
	await signUp(page, email);
	await page.goto('/settings/data', { waitUntil: 'networkidle' });
	await page.locator('input[name="releases"]').check({ force: true });
	await page.getByTestId('emails-save').click();
	await expect(page.locator('input[name="releases"]')).toBeChecked();

	const pt = testInfo.outputPath('issue.pt.md');
	const en = testInfo.outputPath('issue.en.md');
	writeFileSync(pt, `---\nsubject: Versão ${stamp}\n---\nA pesquisa ficou mais rápida.\n`);
	writeFileSync(
		en,
		`---\nsubject: Version ${stamp}\nbutton: See what changed\nurl: /notes\n---\n## What changed\n\nSearch is **faster**.\n`
	);
	const env = {
		...process.env,
		DATABASE_URL: loadEnv('development', process.cwd(), '').DATABASE_URL
	};
	const run = (...extra: string[]) =>
		execFileSync(
			'node',
			['scripts/send-issue.ts', '--list', 'releases', '--pt', pt, '--en', en, ...extra],
			{ env, encoding: 'utf8' }
		);
	expect(run()).toContain('nothing queued');
	expect(run('--send')).toContain('Queued issue');

	await tick(page);
	const mail = await waitForEmail(email, 30_000, new Set(), (s) => s === `Version ${stamp}`);
	expect(mail.text).toContain('Search is **faster**.');
	expect(mail.text).toContain('See what changed: http');
	await page.goto(firstLink(mail.text, '?list=releases'), { waitUntil: 'networkidle' });
	await expect(page.getByRole('heading', { level: 1 })).toContainText('Version and security');
	await page.getByTestId('unsubscribe-confirm').click();
	await expect(page.getByTestId('unsubscribed')).toBeVisible();
	await page.goto('/settings/data', { waitUntil: 'networkidle' });
	await expect(page.locator('input[name="releases"]')).not.toBeChecked();
});

test('the weekly summary on Monday at 08:30 in Lisbon (flow B)', async ({ page, baseURL }) => {
	const email = `e2e-weekly-${Date.now()}@example.test`;
	await signUp(page, email, { marketing: true });
	const client = await connectWithToken(
		new URL('/mcp', baseURL),
		await createTokenInUi(page, 'Weekly assistant')
	);
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Plans/Kitchen.md', content: '# Kitchen\n\n- [ ] ask for a quote\n' }
	});
	await client.close();
	// The coming Monday 08:30 in Lisbon: this week's work is inside the week it sums up.
	await tick(page, new Date(nextWeeklySlot(new Date()).at.getTime() + 60_000));
	const mail = await waitForEmail(email, 30_000, new Set(), (s) =>
		s.includes('Your week in the notebook')
	);
	expect(mail.text).toContain('Notes your assistant created this week: 1.');
	expect(mail.text).toContain('Open tasks in your notebook: 1.');
	expect(mail.text).toContain('/notes/Plans/Kitchen.md');
});
