import { expect, test } from './helpers/test';

/** Development and CI values of the review account (not secrets). */
const REVIEW_EMAIL = 'review@caderno.test';
const REVIEW_PASSWORD = 'review-account-e2e-password';

test('the review account signs in with a password; nobody else can', async ({ page }) => {
	await page.goto('/login', { waitUntil: 'networkidle' });
	await page.getByTestId('review-login-link').click();
	await expect(page).toHaveURL(/\/login\/review/);

	await page.getByLabel('Email').fill(REVIEW_EMAIL);
	await page.getByLabel('Password').fill('not-the-password');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByTestId('review-login-error')).toBeVisible();

	// Another account cannot use passwords, even through the auth API.
	const other = await page.request.post('/api/auth/sign-in/email', {
		data: { email: 'someone@example.test', password: REVIEW_PASSWORD },
		headers: { origin: new URL(page.url()).origin }
	});
	expect(other.status()).toBe(401);

	await page.getByLabel('Password').fill(REVIEW_PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/\/notes/);
});
