import { strToU8, zipSync } from 'fflate';
import { expect, test } from './helpers/test';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken, textOf } from './helpers/mcp-client';
import { waitForEmail } from './helpers/mailpit';

/**
 * Plans as configuration (config/plans.e2e.json: free plan with 30 notes, warnings at 24
 * and 28): the connector warns, creation stops at the limit while editing goes on, and
 * the simulated checkout lifts the limit.
 */
test('note limit, warnings and the simulated upgrade', async ({ page, baseURL }) => {
	const email = `e2e-plans-${Date.now()}@example.test`;
	await signIn(page, email);
	const files: Record<string, Uint8Array> = {};
	for (let i = 1; i <= 28; i++) files[`Arquivo/nota ${i}.md`] = strToU8(`# Nota ${i}`);
	await page.goto('/settings/data', { waitUntil: 'networkidle' });
	await page.getByTestId('import-file').setInputFiles({
		name: 'notes.zip',
		mimeType: 'application/zip',
		buffer: Buffer.from(zipSync(files))
	});
	await page.getByTestId('import-submit').click();
	// In the page; the same text is also read out through the live region.
	await expect(page.locator('main').getByText('28 new, 0 replaced')).toBeVisible();

	const token = await createTokenInUi(page, 'Plans script');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);

	await test.step('the connector warns in one factual line near the limit', async () => {
		const r = textOf(
			await client.callTool({ name: 'write_note', arguments: { path: 'a.md', content: 'a' } })
		);
		expect(r).toContain('Notebook usage: 29 of 30 notes.');
	});

	await test.step('at the limit, new notes are refused but editing goes on', async () => {
		await client.callTool({ name: 'write_note', arguments: { path: 'b.md', content: 'b' } });
		const refused = await client.callTool({
			name: 'write_note',
			arguments: { path: 'c.md', content: 'c' }
		});
		expect(refused.isError).toBe(true);
		expect(textOf(refused)).toContain('limit');
		const edited = await client.callTool({
			name: 'edit_note',
			arguments: { path: 'a.md', content: ' more' }
		});
		expect(edited.isError).toBeFalsy();

		await page.goto('/settings/plan', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('plan-card')).toContainText('30 of 30');
		// Plan emails (transactional): the second threshold and the limit.
		await waitForEmail(email, 30_000, new Set(), (s) => s.includes('Almost at the limit'));
		await waitForEmail(email, 30_000, new Set(), (s) => s.includes('reached 30 notes'));
	});

	await test.step('the simulated checkout lifts the limit', async () => {
		await page.getByTestId('open-checkout').click();
		await page.locator('input[name="name"]').fill('Ana Teste');
		await page.locator('input[name="vatNumber"]').fill('123456789');
		await page.getByTestId('checkout-submit').click();
		await expect(page.getByTestId('plan-card')).toContainText('Personal');
		const created = await client.callTool({
			name: 'write_note',
			arguments: { path: 'c.md', content: 'c' }
		});
		expect(created.isError).toBeFalsy();
	});
	await client.close();
});
