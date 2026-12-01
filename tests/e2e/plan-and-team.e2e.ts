import { expect, test, type Page } from './helpers/test';
import { axeFindings, describeFindings, type AxeFinding } from './helpers/axe';
import { signIn, startTeamTrial } from './helpers/flows';
import { firstLink, waitForEmail } from './helpers/mailpit';

/**
 * The plan page and the Team tab: the plan card holds the ways up (Personal and Team), Team
 * opens its trial and purchase in a window (on the page itself without JavaScript), and only a
 * team's admins have the Team tab. A member finds the team in the plan card and leaves it there.
 * No plan values are asserted: they come from the configuration.
 */

const SIZES = [
	{ width: 1440, height: 900 },
	{ width: 390, height: 844 }
];

const teamTab = (page: Page) =>
	page
		.getByRole('navigation', { name: 'Settings' })
		.getByRole('link', { name: 'Team', exact: true });

test('the plan card offers Personal and Team; Team opens its trial and purchase in a window', async ({
	page
}) => {
	test.setTimeout(180_000);
	const stamp = Date.now();
	const teamName = `Equipa janela ${stamp}`;
	await signIn(page, `e2e-plan-offer-${stamp}@example.test`);
	const found: AxeFinding[] = [];

	await test.step('both ways up are in the plan card; the invitation card stays outside it', async () => {
		await page.goto('/settings/plan', { waitUntil: 'networkidle' });
		const card = page.getByTestId('plan-card');
		const personal = card.getByTestId('plan-offer-personal');
		await expect(personal.getByRole('heading', { name: 'Move to Personal' })).toBeVisible();
		await expect(personal.getByRole('link', { name: 'Choose Personal' })).toBeVisible();
		const team = card.getByTestId('plan-offer-team');
		await expect(team.getByRole('heading', { name: 'Move to Team' })).toBeVisible();
		await expect(team.getByRole('link', { name: 'Choose Team' })).toBeVisible();
		// No second card for Personal; the invitation card stays below the plan card.
		await expect(page.getByTestId('plan-offer-personal')).toHaveCount(1);
		await expect(page.getByTestId('plan-invite')).toBeVisible();
		await expect(card.getByTestId('plan-invite')).toHaveCount(0);
		await expect(teamTab(page)).toHaveCount(0);
		// Someone without a team who opens the old Team address lands on the offer.
		await page.goto('/settings/team', { waitUntil: 'networkidle' });
		await expect(page).toHaveURL(/\/settings\/plan\?team$/);
	});

	await test.step('Team opens the trial and the purchase in a window; axe with and without it', async () => {
		for (const size of SIZES) {
			await page.setViewportSize(size);
			await page.goto('/settings/plan', { waitUntil: 'networkidle' });
			found.push(...(await axeFindings(page, `/settings/plan at ${size.width}`)));
			await page.getByTestId('plan-card').getByTestId('open-team-offer').click();
			const dialog = page.getByTestId('team-offer-dialog');
			await expect(dialog.getByRole('heading', { name: 'Move to Team' })).toBeVisible();
			await expect(dialog.getByTestId('team-offer-trial')).toBeVisible();
			await expect(dialog.getByTestId('team-offer-buy')).toBeVisible();
			found.push(...(await axeFindings(page, `team offer window at ${size.width}`)));
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();
		}
	});

	await test.step('the trial starts from the window; the new admin gets the Team tab', async () => {
		await startTeamTrial(page, teamName);
		await expect(teamTab(page)).toBeVisible();
		for (const size of SIZES) {
			await page.setViewportSize(size);
			await page.goto('/settings/team', { waitUntil: 'networkidle' });
			found.push(...(await axeFindings(page, `/settings/team at ${size.width}`)));
		}
		await page.goto('/settings/plan', { waitUntil: 'networkidle' });
		const team = page.getByTestId('plan-card').getByTestId('plan-team');
		await expect(team).toContainText(teamName);
		await expect(team.getByTestId('plan-team-manage')).toBeVisible();
		await expect(page.getByTestId('plan-offer-team')).toHaveCount(0);
	});

	expect(found, describeFindings(found)).toEqual([]);
});

test('without JavaScript the team offer opens on the plan page, and its trial works', async ({
	browser
}) => {
	const stamp = Date.now();
	const teamName = `Equipa sem JS ${stamp}`;
	const signedIn = await browser.newContext();
	await signIn(await signedIn.newPage(), `e2e-plan-nojs-${stamp}@example.test`);
	const storageState = await signedIn.storageState();
	await signedIn.close();

	const context = await browser.newContext({ javaScriptEnabled: false, storageState });
	const page = await context.newPage();
	await page.goto('/settings/plan');
	await page.getByTestId('plan-card').getByTestId('open-team-offer').click();
	await expect(page).toHaveURL(/\/settings\/plan\?team$/);
	const offer = page.getByTestId('plan-card').getByTestId('plan-offer-team');
	await expect(offer.getByTestId('team-offer-trial')).toBeVisible();
	await expect(offer.getByTestId('team-offer-buy')).toBeVisible();
	await offer.locator('form[action$="/teamTrial"] input[name="teamName"]').fill(teamName);
	await offer.getByTestId('team-trial-submit').click();
	await expect(page).toHaveURL(/\/settings\/team$/);
	await expect(page.getByTestId('team-card')).toContainText(teamName);
	await context.close();
});

test('the plan page tells a refunded checkout that the payment could not be applied', async ({
	page
}) => {
	await signIn(page, `e2e-plan-refused-${Date.now()}@example.test`);
	await page.goto('/settings/plan?payment=refused', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('payment-refused')).toHaveText(
		'We could not apply this payment, so we refunded it.'
	);
});

test('a member sees the team in the plan card and leaves it there; only admins have the Team tab', async ({
	browser
}) => {
	test.setTimeout(180_000);
	const stamp = Date.now();
	const teamName = `Equipa membro ${stamp}`;
	const memberEmail = `e2e-plan-member-${stamp}@example.test`;
	const admin = await (await browser.newContext()).newPage();
	const member = await (await browser.newContext()).newPage();
	await signIn(admin, `e2e-plan-admin-${stamp}@example.test`);
	await signIn(member, memberEmail);

	await test.step('the admin starts a trial and invites someone with an account', async () => {
		await startTeamTrial(admin, teamName);
		await admin.locator('form[action="?/invite"] input[name="email"]').fill(memberEmail);
		await admin.getByTestId('team-invite-submit').click();
		await expect(admin.getByTestId('team-pending')).toContainText(memberEmail);
		const invite = await waitForEmail(memberEmail, 30_000, new Set(), (s) => s.includes(teamName));
		expect(firstLink(invite.text, '/settings/plan')).toBeTruthy();
	});

	await test.step('the member joins on the plan page and sees the team in the plan card', async () => {
		await member.goto('/settings/plan', { waitUntil: 'networkidle' });
		await member
			.getByTestId('team-invitation')
			.filter({ hasText: teamName })
			.getByRole('button', { name: 'Join' })
			.click();
		const team = member.getByTestId('plan-card').getByTestId('plan-team');
		await expect(team).toContainText(teamName);
		await expect(team).toContainText('Member');
		await expect(team.getByRole('link', { name: 'Open the team space' })).toBeVisible();
		await expect(member.getByTestId('plan-offer-team')).toHaveCount(0);
		await expect(teamTab(member)).toHaveCount(0);
		await member.goto('/settings/team', { waitUntil: 'networkidle' });
		await expect(member).toHaveURL(/\/settings\/plan$/);
		await expect(teamTab(admin)).toBeVisible();
	});

	await test.step('leaving asks first; Cancel keeps the team, Leave leaves it', async () => {
		const team = member.getByTestId('plan-team');
		await team.getByTestId('plan-team-leave').click();
		const confirm = member.getByRole('alertdialog');
		await expect(confirm).toContainText(teamName);
		await confirm.getByRole('button', { name: 'Cancel' }).click();
		await expect(confirm).toBeHidden();
		await expect(team).toBeVisible();
		await team.getByTestId('plan-team-leave').click();
		await confirm.getByRole('button', { name: 'Leave the team' }).click();
		await expect(member.getByTestId('team-done')).toBeVisible();
		await expect(member.getByTestId('plan-team')).toHaveCount(0);
		await expect(member.getByTestId('plan-offer-team')).toBeVisible();
	});

	await test.step('the last admin still cannot leave', async () => {
		await admin.goto('/settings/team', { waitUntil: 'networkidle' });
		await admin.getByTestId('team-card').getByRole('button', { name: 'Leave the team' }).click();
		await admin.getByRole('alertdialog').getByRole('button', { name: 'Leave the team' }).click();
		await expect(admin.getByTestId('team-refusal')).toBeVisible();
		await expect(admin.getByTestId('team-card')).toBeVisible();
	});

	await admin.context().close();
	await member.context().close();
});
