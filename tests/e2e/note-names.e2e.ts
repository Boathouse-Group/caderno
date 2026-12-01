import { expect, test } from './helpers/test';
import { sql } from './helpers/database';
import { signIn } from './helpers/flows';

/*
 * The address of a note is its path: a note opens by the address typed in the browser, and a
 * link to it, from a note or from the sidebar, reaches it, whatever its name holds. The rules
 * are decision 0137; every other operation is proved by `src/lib/server/notes/note-names.spec.ts`.
 */

const FOLDER = '__data.json';
const ODD = 'what? 100% & +1 ; a: b';
const MARKUP = "\"><img src=x onerror=alert(1)> & 'x'";
const userOf = `(select id from "user" where email = $1)`;
/** "café" with the accent as a separate mark (NFD); the note's name is stored in NFC. */
const NFD = `cafe${String.fromCodePoint(0x301)}`;

/** The address the browser gets when a person types the path: each segment encoded. */
const typed = (path: string) => `/notes/${path.split('/').map(encodeURIComponent).join('/')}`;

test('a note opens by its address and by a link, whatever its name holds', async ({ page }) => {
	const email = `e2e-names-${Date.now()}@example.test`;
	await signIn(page, email);
	const alerts: string[] = [];
	page.on('dialog', (dialog) => {
		alerts.push(dialog.message());
		void dialog.dismiss();
	});

	for (const path of [FOLDER, '%2e%2e']) {
		await sql(`insert into folder (owner_id, path) values (${userOf}, $2)`, [email, path]);
	}
	const notes: [string, string][] = [
		[`${FOLDER}/${ODD}.md`, 'odd text'],
		[`${MARKUP}.md`, 'markup text'],
		['café.md', 'accented text'],
		['%2e%2e/%252F.md', 'encoded text'],
		['Index.md', `- [[${ODD}]]\n- [[${NFD}]]\n`]
	];
	for (const [path, content] of notes) {
		await sql(`insert into note (owner_id, path, content) values (${userOf}, $2, $3)`, [
			email,
			path,
			content
		]);
	}

	await test.step('typed addresses open the note, its name shown as text', async () => {
		for (const [path, content] of notes.slice(0, 4)) {
			await page.goto(typed(path), { waitUntil: 'networkidle' });
			const name = path.split('/').pop()!.replace(/\.md$/, '');
			await expect(page.getByTestId('note-title')).toHaveText(name);
			await expect(page.getByTestId('note-content')).toContainText(content);
			await expect(page).toHaveTitle(
				new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · `)
			);
		}
		await expect(page.locator('img[src="x"]')).toHaveCount(0);
	});

	await test.step('links in a note and in the sidebar reach the note', async () => {
		await page.goto(typed('Index.md'), { waitUntil: 'networkidle' });
		await page.getByTestId('note-content').getByRole('link', { name: ODD }).click();
		await expect(page.getByTestId('note-title')).toHaveText(ODD);
		await page.goBack({ waitUntil: 'networkidle' });
		await page.getByTestId('note-content').getByRole('link').nth(1).click();
		await expect(page.getByTestId('note-title')).toHaveText('café');

		await page.getByRole('link', { name: `Open the folder ${FOLDER}`, exact: true }).click();
		await expect(page.getByRole('heading', { level: 1 })).toContainText(FOLDER);
		await page.getByRole('link', { name: ODD }).first().click();
		await expect(page.getByTestId('note-title')).toHaveText(ODD);
	});

	expect(alerts).toEqual([]);
});
