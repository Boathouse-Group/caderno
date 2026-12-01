import { expect, test, type Locator, type Page } from './helpers/test';
import { signIn } from './helpers/flows';

/**
 * The main flows with the keyboard only: the skip link, a visible focus on every element the
 * Tab key reaches, signing in, creating and editing a note (the editor lets the focus out),
 * and a dialog that keeps the focus inside and gives it back when it closes.
 */

/** Presses Tab until the locator has the focus. */
async function tabTo(page: Page, target: Locator, max = 80): Promise<void> {
	for (let i = 0; i < max; i++) {
		await page.keyboard.press('Tab');
		if (await target.evaluate((el) => el === document.activeElement)) return;
	}
	throw new Error(`Tab never reached ${target.toString()}`);
}

/**
 * Tabs through the page and returns every focused element that shows no focus ring. One
 * listener in the page records each stop as the focus lands on it, so the Tabs need no round
 * trip each to read the page.
 */
async function unseenFocus(page: Page, steps: number): Promise<string[]> {
	await page.evaluate(() => {
		// Styles at their final value at once, so the listener reads the ring and not a transition.
		const still = document.createElement('style');
		still.textContent = '*, *::before, *::after { transition: none !important; }';
		document.head.append(still);
		const unseen: string[] = [];
		(window as unknown as { __unseenFocus: string[] }).__unseenFocus = unseen;
		document.addEventListener('focusin', () => {
			const el = document.activeElement as HTMLElement | null;
			if (!el || el === document.body) return;
			// The ring may sit on the element or, for a hidden input, on its card.
			const ringed = [el, el.parentElement, el.closest('label')].some((node) => {
				if (!node) return false;
				const style = getComputedStyle(node);
				const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
				return outline || style.boxShadow.includes('rgb(18, 62, 134)');
			});
			const editor = el.closest('.cm-editor') !== null;
			const name = `${el.tagName.toLowerCase()} "${(el.innerText || el.getAttribute('aria-label') || el.getAttribute('name') || '').trim().slice(0, 40)}"`;
			if (!ringed && !editor) unseen.push(name);
		});
	});
	await page.locator('body').focus();
	for (let i = 0; i < steps; i++) await page.keyboard.press('Tab');
	return page.evaluate(() => (window as unknown as { __unseenFocus: string[] }).__unseenFocus);
}

test('the skip link is the first stop and jumps to the content', async ({ page }) => {
	await page.goto('/', { waitUntil: 'networkidle' });
	await page.keyboard.press('Tab');
	const skip = page.getByTestId('skip-link');
	await expect(skip).toBeFocused();
	expect((await skip.boundingBox())!.width).toBeGreaterThan(40);
	await page.keyboard.press('Enter');
	await expect(page.locator('#main')).toBeFocused();
});

test('every element the Tab key reaches shows where the focus is', async ({ page }) => {
	for (const path of ['/', '/login', '/precos', '/ligar/claude']) {
		await page.goto(path, { waitUntil: 'networkidle' });
		expect.soft(await unseenFocus(page, 30), path).toEqual([]);
	}
	await signIn(page, `e2e-keys-focus-${Date.now()}@example.test`);
	for (const path of [
		'/notes',
		'/settings/connections',
		'/settings/sharing',
		'/settings/data',
		'/settings/plan?team'
	]) {
		await page.goto(path, { waitUntil: 'networkidle' });
		expect.soft(await unseenFocus(page, 45), path).toEqual([]);
	}
});

test('sign in by keyboard', async ({ page }) => {
	await page.goto('/login', { waitUntil: 'networkidle' });
	const email = page.locator('input[name="email"]');
	await tabTo(page, email);
	await page.keyboard.type(`e2e-keys-login-${Date.now()}@example.test`);
	await page.keyboard.press('Enter');
	await expect(page.locator('[role="status"] h1')).toBeVisible();
});

test('create, write and delete a note by keyboard', async ({ page }) => {
	await signIn(page, `e2e-keys-notes-${Date.now()}@example.test`);
	await page.goto('/notes', { waitUntil: 'networkidle' });

	await test.step('a new note from the button, the name typed, Enter', async () => {
		const button = page.getByTestId('new-note');
		await tabTo(page, button);
		await page.keyboard.press('Enter');
		const dialog = page.getByTestId('create-note-dialog');
		await expect(dialog).toBeVisible();
		await expect(dialog.locator('input[name="name"]')).toBeFocused();
		await page.keyboard.type('Teclado');
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/notes\/Teclado\.md$/);
	});

	await test.step('the editor takes the text and lets the focus out to Save', async () => {
		const editor = page.locator('.cm-content');
		await expect(editor).toBeFocused();
		await page.keyboard.type('Escrito só com o teclado.');
		await page.keyboard.press('Tab');
		const save = page.locator('form[action="?/save"] button[type="submit"]');
		await expect(save).toBeFocused();
		await page.keyboard.press('Enter');
		await expect(page.getByTestId('note-content')).toContainText('Escrito só com o teclado.');
	});

	await test.step('a dialog keeps the focus inside and gives it back on Escape', async () => {
		const trigger = page.getByTestId('note-delete');
		await page.locator('body').focus();
		await tabTo(page, trigger);
		await page.keyboard.press('Enter');
		const dialog = page.getByTestId('delete-note-dialog');
		await expect(dialog).toBeVisible();
		for (let i = 0; i < 6; i++) {
			await page.keyboard.press('Tab');
			// Inside the dialog, or out to the browser's own controls; never on the page behind.
			const behind = await dialog.evaluate((d) => {
				const active = document.activeElement;
				return active !== null && active !== document.body && !d.contains(active);
			});
			expect(behind).toBe(false);
		}
		await page.keyboard.press('Escape');
		await expect(dialog).toBeHidden();
		await expect(trigger).toBeFocused();
	});

	await test.step('the delete itself, by keyboard', async () => {
		const dialog = page.getByTestId('delete-note-dialog');
		// Under a loaded test run the browser may still be finishing the previous close.
		await expect(async () => {
			await page.getByTestId('note-delete').press('Enter');
			await expect(dialog).toBeVisible({ timeout: 2_000 });
		}).toPass();
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(/\/notes$/);
		await expect(page.getByTestId('deleted-alert')).toBeVisible();
		await expect(page.getByTestId('live-region')).toContainText('Teclado');
	});
});
