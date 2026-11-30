import { expect, test } from './helpers/test';
import { signUp } from './helpers/flows';
import { existingEmailIds, signInCode, waitForEmail } from './helpers/mailpit';
import { ageSessions, confirmWithCode } from './helpers/recent-sign-in';

/**
 * "End other sessions" in the Sign-in tab: after a recent sign-in, every other session of the
 * account ends and this one stays. With an older sign-in the recent sign-in's steps come first.
 */

test('ends the other sessions after the window, and keeps this one', async ({ page, browser }) => {
	const email = `e2e-end-sessions-${Date.now()}@example.test`;
	await signUp(page, email);
	const elsewhere = await browser.newContext();
	const other = await elsewhere.newPage();
	await signUp(other, email);

	await test.step('an old sign-in: the window, a code, the question, then the sessions end', async () => {
		await ageSessions(email);
		await page.goto('/settings/sign-in', { waitUntil: 'networkidle' });
		await page.getByTestId('sessions-end').click();
		await confirmWithCode(page.getByTestId('recent-sign-in-dialog'), email);
		const question = page.getByTestId('confirm-dialog');
		await expect(question).toContainText('End every other session?');
		await question.getByRole('button', { name: 'End other sessions' }).click();
		// The other browser and this browser's session before the code.
		await expect(page.getByTestId('sessions-ended')).toHaveText('Done. Sessions ended: 2.');
	});

	await test.step('this browser stays signed in, the other one is signed out', async () => {
		await page.goto('/notes');
		await expect(page).toHaveURL(/\/notes/);
		await other.goto('/settings/sign-in');
		await expect(other).toHaveURL(/\/login/);
	});

	await test.step('a recent sign-in goes straight to the question; none left to end', async () => {
		await page.goto('/settings/sign-in', { waitUntil: 'networkidle' });
		await page.getByTestId('sessions-end').click();
		await expect(page.getByTestId('recent-sign-in-dialog')).toBeHidden();
		await page
			.getByTestId('confirm-dialog')
			.getByRole('button', { name: 'End other sessions' })
			.click();
		await expect(page.getByTestId('sessions-ended')).toHaveText('There were no other sessions.');
	});

	await test.step('Cancel ends nothing', async () => {
		await signUp(other, email);
		await page.goto('/settings/sign-in', { waitUntil: 'networkidle' });
		await page.getByTestId('sessions-end').click();
		await page.getByTestId('confirm-dialog').getByRole('button', { name: 'Cancel' }).click();
		await expect(page.getByTestId('sessions-ended')).toHaveCount(0);
		await other.goto('/settings/sign-in');
		await expect(other).toHaveURL(/\/settings\/sign-in/);
	});

	await elsewhere.close();
});

test('without JavaScript an old sign-in shows the code in the card, then ends the sessions', async ({
	page,
	browser
}) => {
	const email = `e2e-end-sessions-nojs-${Date.now()}@example.test`;
	await signUp(page, email);
	await ageSessions(email);

	const context = await browser.newContext({
		javaScriptEnabled: false,
		storageState: await page.context().storageState()
	});
	const plain = await context.newPage();
	await plain.goto('/settings/sign-in');
	const card = plain.getByTestId('sessions-card');
	await card.getByTestId('sessions-end').click();

	await expect(card.getByTestId('recent-sign-in')).toBeVisible();
	await expect(plain.getByTestId('sessions-ended')).toHaveCount(0);
	const sentBefore = await existingEmailIds(email);
	await card.getByTestId('recent-sign-in-send').click();
	const mail = await waitForEmail(email, 30_000, sentBefore);
	await plain
		.getByTestId('sessions-card')
		.locator('input[name="code"]')
		.fill(signInCode(mail.text));
	await plain.getByTestId('recent-sign-in-confirm').click();
	await expect(plain.getByTestId('recent-sign-in-confirmed')).toBeVisible();

	await plain.getByTestId('sessions-card').getByTestId('sessions-end').click();
	// The first browser's session: the code made this one.
	await expect(plain.getByTestId('sessions-ended')).toHaveText('Done. Sessions ended: 1.');
	await page.goto('/settings/sign-in');
	await expect(page).toHaveURL(/\/login/);
	await context.close();
});
