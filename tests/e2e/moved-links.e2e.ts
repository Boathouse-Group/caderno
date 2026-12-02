import { expect, test } from './helpers/test';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';
import { sql } from './helpers/database';

/**
 * An agent's move leaves the links in a private note as they were. The note shows where the
 * moved note is now, and "Fix the link" repairs that note, without scripts too.
 */
test('a note with a link to a moved note offers to fix it', async ({ page, browser, baseURL }) => {
	test.setTimeout(120_000);
	const email = `e2e-moved-links-${Date.now()}@example.test`;
	await signIn(page, email);

	await test.step('an agent moves a note that a private note links to', async () => {
		const client = await connectWithToken(
			new URL('/mcp', baseURL),
			await createTokenInUi(page, 'M')
		);
		await client.callTool({
			name: 'write_note',
			arguments: { path: 'Projects/Plan.md', content: 'The plan' }
		});
		await client.callTool({
			name: 'write_note',
			arguments: { path: 'Personal/Index.md', content: 'See [[Projects/Plan]].' }
		});
		const [owner] = await sql<{ id: string }>('select id from "user" where email = $1', [email]);
		await sql(`update folder set is_private = true where owner_id = $1 and path = 'Personal'`, [
			owner.id
		]);
		const result = await client.callTool({
			name: 'move_note',
			arguments: { from: 'Projects/Plan.md', to: 'Projects/Goals.md' }
		});
		const [first] = result.content as { type: string; text: string }[];
		expect(first.text).toContain(
			'Links in notes this connection cannot change were left as they were. In a folder others shared with the user (not the team space), links by the note name alone were also left as they were. The person can fix links on the site, except in such a folder or where only team admins may change the note.'
		);
		await client.close();
	});

	await test.step('the note says where the linked note is now', async () => {
		await page.goto('/notes/Personal/Index.md', { waitUntil: 'networkidle' });
		const notice = page.getByTestId('moved-links');
		await expect(notice).toContainText(
			'This note links to "Projects/Plan", which moved to Projects/Goals.'
		);
		await expect(notice.getByRole('button', { name: 'Fix the link' })).toBeVisible();
		await expect(notice.getByRole('link', { name: 'Projects/Goals' })).toHaveAttribute(
			'href',
			/\/notes\/Projects\/Goals\.md$/
		);
	});

	await test.step('"Fix the link" repairs the note without scripts', async () => {
		const context = await browser.newContext({
			javaScriptEnabled: false,
			ignoreHTTPSErrors: true,
			baseURL,
			storageState: await page.context().storageState()
		});
		const bare = await context.newPage();
		await bare.goto('/notes/Personal/Index.md');
		await bare.getByRole('button', { name: 'Fix the link' }).click();
		await expect(bare.getByTestId('links-fixed')).toHaveText('Links fixed in this note.');
		await expect(bare.getByTestId('moved-links')).toHaveCount(0);
		// Without scripts the note shows as plain text (decision 0150): the link is in its text.
		await expect(bare.getByTestId('note-content').locator('.note-plain')).toHaveText(
			'See [[Projects/Goals]].'
		);
		await context.close();
	});
});
