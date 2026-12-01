import { expect, test } from './helpers/test';
import { createTokenInUi, signUp } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';
import { firstLink, waitForEmail } from './helpers/mailpit';

/** The empty notebook guides the first steps live, templates do not count, guides exist per client. */
test('three live steps until the first note is opened', async ({ page, baseURL }) => {
	await signUp(page, `e2e-onboard-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Onboarding script');

	await page.goto('/notes', { waitUntil: 'networkidle' });
	const status = page.getByTestId('onboarding-status');
	const steps = page.getByTestId('onboarding');
	await expect(status).toContainText('Waiting for your assistant');
	await expect(steps.getByText('Your connector link')).toBeVisible();
	await expect(steps.getByTestId('onboarding-guides')).toBeVisible();
	await expect(steps.getByTestId('onboarding-connect-done')).toHaveCount(0);

	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	await client.callTool({ name: 'list_notes', arguments: {} });
	await expect(status).toContainText('Your assistant is connected', { timeout: 15_000 });
	// Connected and still no notes: the step is done and gets out of the way.
	await expect(steps.getByTestId('onboarding-connect-done')).toBeVisible();
	await expect(steps.getByText('Your connector link')).toHaveCount(0);
	await expect(steps.getByTestId('onboarding-guides')).toHaveCount(0);
	// The link and the guides are still in the settings.
	expect((await page.request.get('/settings/connections')).status()).toBe(200);

	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Ideias/Primeira.md', content: '# Primeira\n\nGuardado pelo assistente.' }
	});
	await client.close();
	await page.getByTestId('onboarding-open').click({ timeout: 15_000 });
	await expect(page.getByTestId('note-content')).toContainText('Guardado pelo assistente.');

	await page.goto('/notes', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('onboarding')).toHaveCount(0);
});

test('the guide buttons of the first step open the guides in the settings', async ({ page }) => {
	await signUp(page, `e2e-onboard-guides-${Date.now()}@example.test`);
	await page.goto('/notes', { waitUntil: 'networkidle' });
	const step = page.getByTestId('onboarding');
	const buttons = step.getByRole('link', { name: 'Cursor', exact: true });
	await expect(buttons).toHaveAttribute(
		'href',
		'/settings/connections?assistant=cursor#connect-assistant'
	);
	// Every guide but Gemini Enterprise's.
	await expect(step.getByRole('link', { name: 'Gemini Enterprise' })).toHaveCount(0);
	for (const link of await step.locator('a[href^="/settings/connections"]').all()) {
		expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(36);
	}
	await buttons.click();
	await expect(page).toHaveURL(/\/settings\/connections\?assistant=cursor#connect-assistant$/);
	await expect(
		page.getByTestId('settings-guide').getByRole('link', { name: 'Cursor', exact: true })
	).toHaveAttribute('aria-current', 'true');
});

test('the text to paste wraps in a box that grows up to a maximum, then scrolls', async ({
	page,
	context
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await signUp(page, `e2e-onboard-paste-${Date.now()}@example.test`);
	await page.goto('/notes', { waitUntil: 'networkidle' });
	const steps = page.getByTestId('onboarding');
	const link = steps.getByRole('textbox', { name: 'Your connector link' });
	const paste = steps.getByRole('textbox', { name: 'Paste this in your assistant' });
	const sentence =
		'Save the decisions of this conversation in my notebook, so we can pick this up later.';
	await expect(paste).toHaveValue(sentence);
	await expect(link).toHaveJSProperty('tagName', 'INPUT');

	const height = async (box: typeof paste) => (await box.boundingBox())!.height;
	/** The box is as tall as its text, with no empty line under it. */
	const fitsText = () =>
		paste.evaluate((el) => {
			const style = getComputedStyle(el);
			const padding = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
			const lines = (el.clientHeight - padding) / parseFloat(style.lineHeight);
			return el.scrollHeight <= el.clientHeight && Math.abs(lines - Math.round(lines)) < 0.05;
		});

	// A short text: one line, as tall as the link's field.
	await page.setViewportSize({ width: 1440, height: 900 });
	await paste.evaluate((el: HTMLTextAreaElement) => {
		el.value = 'Short.';
		el.dispatchEvent(new Event('input', { bubbles: true }));
	});
	await expect.poll(() => height(paste)).toBe(await height(link));
	await page.reload({ waitUntil: 'networkidle' });

	// On a phone the sentence wraps, all of it shown, with the button below the box.
	await page.setViewportSize({ width: 390, height: 844 });
	await expect.poll(() => height(paste)).toBeGreaterThan(await height(link));
	await expect.poll(fitsText).toBe(true);
	const copy = steps
		.locator('[data-slot="field"]')
		.filter({ hasText: 'Paste this in your assistant' })
		.getByRole('button');
	expect((await copy.boundingBox())!.y).toBeGreaterThan(
		(await paste.boundingBox())!.y + (await height(paste))
	);
	expect((await copy.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	// Past the maximum it scrolls, and the keyboard reaches it.
	expect(await paste.evaluate((el) => getComputedStyle(el).maxHeight)).toBe('160px');
	expect(await paste.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
	await paste.focus();
	await expect(paste).toBeFocused();

	await copy.click();
	await expect(copy).toHaveText('Copied');
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(sentence);
});

test('the three steps stay away from someone who already has notes', async ({ page }) => {
	await signUp(page, `e2e-onboard-notes-${Date.now()}@example.test`);
	await page.goto('/notes', { waitUntil: 'networkidle' });
	await expect(page.getByTestId('onboarding')).toBeVisible();

	// A note written on the site, before any assistant.
	await page.getByTestId('new-note').click();
	const dialog = page.getByRole('dialog', { name: 'New note' });
	await dialog.getByLabel('Name').fill('Lista');
	await dialog.getByRole('button', { name: 'Create note' }).click();
	await expect(page).toHaveURL(/\/notes\/Lista\.md/);

	// The Demo folder's notes never hid the steps; the person's own note does.
	await page.goto('/notes', { waitUntil: 'networkidle' });
	await expect(
		page.getByTestId('recent').getByTestId('note-link').filter({ hasText: 'Lista' })
	).toBeVisible();
	await expect(page.getByTestId('onboarding')).toHaveCount(0);
});

test('a starter template that does not count toward the plan, and the connection guides', async ({
	page
}) => {
	await signUp(page, `e2e-template-${Date.now()}@example.test`);
	await page.goto('/notes', { waitUntil: 'networkidle' });
	await page.getByTestId('template-personal-project').click();
	await expect(page).toHaveURL(/\/notes\/My%20project\/My%20project\.md$/);
	await expect(page.getByTestId('note-content')).toContainText('Decisions');

	await page.goto('/settings/plan');
	await expect(page.getByTestId('plan-card')).toContainText('0 of 30');

	await page.goto('/ligar/claude-code');
	await expect(page.locator('pre')).toContainText('claude mcp add --transport http');
	expect((await page.request.get('/ligar/unknown')).status()).toBe(404);
	// The guides that were renamed keep their old addresses, as permanent redirects.
	for (const [old, renamed] of [
		['le-chat', 'mistral-vibe'],
		['vscode', 'github-copilot']
	]) {
		const response = await page.request.get(`/ligar/${old}`, { maxRedirects: 0 });
		expect(response.status()).toBe(308);
		expect(response.headers()['location']).toBe(`/ligar/${renamed}`);
	}
});

test('the welcome email is a service message; with consent, the first-note email can be unsubscribed', async ({
	page,
	baseURL
}) => {
	const email = `e2e-consent-${Date.now()}@example.test`;
	await signUp(page, email, { marketing: true });
	const welcome = await waitForEmail(email, 30_000, new Set(), (s) =>
		s.includes('notebook is ready')
	);
	expect(welcome.text).toContain('The Caderno team');
	expect(welcome.text).not.toContain('/email/unsubscribe/');

	const token = await createTokenInUi(page, 'Consent script');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	await client.callTool({ name: 'write_note', arguments: { path: 'First.md', content: 'hello' } });
	await client.close();
	const firstNote = await waitForEmail(email, 30_000, new Set(), (s) => s.includes('first note'));
	await page.goto(firstLink(firstNote.text, '/email/unsubscribe/'), { waitUntil: 'networkidle' });
	await page.getByTestId('unsubscribe-confirm').click();
	await expect(page.getByTestId('unsubscribed')).toBeVisible();
});
