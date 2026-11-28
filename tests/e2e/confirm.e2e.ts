import type { Locator, Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { choose, createTokenInUi, signUp } from './helpers/flows';

/**
 * Destructive buttons ask first, in the page's alert dialog. Cancel must leave everything as it
 * was, with no request to the action at all; the agreeing answer must run the action. Covers a
 * recycle bin delete, an API token revoke and a manual OAuth client delete, with no assistant
 * connection. The browser's own `confirm()` must never open.
 */

/** Signs up, and returns the browser dialogs that open from now on (dismissed at once). */
async function start(page: Page, kind: string): Promise<string[]> {
	await signUp(page, `e2e-confirm-${kind}-${Date.now()}@example.test`);
	await page.waitForLoadState('networkidle');
	const native: string[] = [];
	page.on('dialog', async (dialog) => {
		native.push(`${dialog.type()}: ${dialog.message()}`);
		await dialog.dismiss();
	});
	return native;
}

/**
 * Clicks `button`, checks the alert dialog's short title and its description, answers it with
 * Cancel or with the agreeing button `agree`, and waits for the dialog to close and the page to
 * settle.
 */
async function answerConfirm(
	page: Page,
	button: Locator,
	answer: 'agree' | 'cancel',
	[title, description]: [string, string],
	agree: string
): Promise<void> {
	await button.click();
	const dialog = page.getByRole('alertdialog');
	await expect(dialog).toBeVisible();
	await expect(dialog).toHaveAccessibleName(title);
	await expect(dialog).toHaveAccessibleDescription(description);
	const choice = answer === 'cancel' ? 'Cancel' : agree;
	await dialog.getByRole('button', { name: choice, exact: true }).click();
	await expect(dialog).toHaveCount(0);
	await page.waitForLoadState('networkidle');
}

/** The POST requests the page sends to the form action `?/<action>`, from now on. */
function postsTo(page: Page, action: string): string[] {
	const sent: string[] = [];
	page.on('request', (request) => {
		if (request.method() === 'POST' && request.url().endsWith(`?/${action}`)) {
			sent.push(request.url());
		}
	});
	return sent;
}

test('the recycle bin: Cancel keeps the note, agreeing deletes it for good', async ({ page }) => {
	const native = await start(page, 'trash');
	await page.getByTestId('new-note').click();
	const create = page.getByRole('dialog', { name: 'New note' });
	await choose(create, 'Folder', 'Top of the notebook');
	await create.getByLabel('Name').fill('Doomed');
	await create.getByRole('button', { name: 'Create note' }).click();
	await expect(page).toHaveURL(/\/notes\/Doomed\.md$/);
	// A new note opens in the editor; saving it leads back to the note and its actions.
	await expect(page.getByRole('textbox', { name: 'Note text' })).toBeFocused();
	await page.keyboard.type('Short-lived');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByTestId('note-content')).toContainText('Short-lived');
	await page.getByTestId('note-delete').click();
	const remove = page.getByRole('alertdialog', { name: 'Delete this note?' });
	await expect(remove).toHaveAccessibleDescription(
		'"Doomed" goes to the recycle bin. You can restore it from there.'
	);
	await remove.getByRole('button', { name: 'Delete note' }).click();
	await expect(page).toHaveURL(/\/notes$/);

	await page.goto('/trash', { waitUntil: 'networkidle' });
	const posts = postsTo(page, 'purge');
	const item = () => page.getByTestId('trash-item').filter({ hasText: 'Doomed.md' });
	const purge = () => item().getByRole('button', { name: 'Delete for good' });

	const question: [string, string] = [
		'Delete for good?',
		'The note "Doomed" and its history are gone for good.'
	];
	await answerConfirm(page, purge(), 'cancel', question, 'Delete for good');
	expect(posts, 'a request to purge after Cancel').toEqual([]);
	await page.reload({ waitUntil: 'networkidle' });
	await expect(item()).toHaveCount(1);

	await answerConfirm(page, purge(), 'agree', question, 'Delete for good');
	expect(posts).toHaveLength(1);
	await expect(item()).toHaveCount(0);
	await page.reload({ waitUntil: 'networkidle' });
	await expect(item()).toHaveCount(0);
	expect(native, 'a browser dialog opened').toEqual([]);
});

test('an API token: Cancel keeps it, agreeing revokes it', async ({ page }) => {
	const native = await start(page, 'token');
	await createTokenInUi(page, 'Confirm script');
	await page.goto('/settings/connections', { waitUntil: 'networkidle' });
	const posts = postsTo(page, 'revoke');
	const revoke = () =>
		page
			.getByTestId('connection-card')
			.filter({ hasText: 'Confirm script' })
			.getByRole('button', { name: 'Revoke' });

	const question: [string, string] = [
		'Revoke this connection?',
		'"Confirm script" stops working right away.'
	];
	await answerConfirm(page, revoke(), 'cancel', question, 'Revoke');
	expect(posts, 'a request to revoke after Cancel').toEqual([]);
	await page.reload({ waitUntil: 'networkidle' });
	await expect(revoke()).toHaveCount(1);

	await answerConfirm(page, revoke(), 'agree', question, 'Revoke');
	expect(posts).toHaveLength(1);
	await expect(revoke()).toHaveCount(0);
	await page.reload({ waitUntil: 'networkidle' });
	await expect(revoke()).toHaveCount(0);
	expect(native, 'a browser dialog opened').toEqual([]);
});

test('a manual OAuth client: Cancel keeps it, agreeing deletes it', async ({ page }) => {
	const native = await start(page, 'client');
	await page.goto('/settings/connections', { waitUntil: 'networkidle' });
	const form = page.locator('form[action="?/createClient"]');
	await form.locator('input[name="name"]').fill('Confirm client');
	await form.locator('textarea[name="redirectUris"]').fill('https://example.test/callback');
	await form.locator('button[type="submit"]').click();
	await expect(page.getByTestId('client-sheet')).toBeVisible();
	await page.reload({ waitUntil: 'networkidle' });

	const posts = postsTo(page, 'deleteClient');
	const card = () => page.getByTestId('client-card').filter({ hasText: 'Confirm client' });
	const remove = () => card().getByRole('button', { name: 'Delete Confirm client' });

	const question: [string, string] = [
		'Delete this client?',
		'Every connection made through "Confirm client" is revoked.'
	];
	await answerConfirm(page, remove(), 'cancel', question, 'Delete');
	expect(posts, 'a request to delete after Cancel').toEqual([]);
	await page.reload({ waitUntil: 'networkidle' });
	await expect(card()).toHaveCount(1);

	await answerConfirm(page, remove(), 'agree', question, 'Delete');
	expect(posts).toHaveLength(1);
	// The live region repeats the message for screen readers; the check is on the visible one.
	await expect(
		page
			.getByText('Client "Confirm client" deleted')
			.and(page.locator(':not([data-testid="live-region"], [data-testid="live-region"] *)'))
	).toBeVisible();
	await page.reload({ waitUntil: 'networkidle' });
	await expect(card()).toHaveCount(0);
	expect(native, 'a browser dialog opened').toEqual([]);
});
