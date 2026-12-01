import { readFile } from 'node:fs/promises';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { expect, test } from './helpers/test';
import { createTokenInUi, signIn } from './helpers/flows';
import { connectWithToken } from './helpers/mcp-client';

/** Search on the site, export (zip and one note) and import of a zip of markdown files. */
test('search, export and import', async ({ page, baseURL }) => {
	await signIn(page, `e2e-data-${Date.now()}@example.test`);
	const token = await createTokenInUi(page, 'Data script');
	const client = await connectWithToken(new URL('/mcp', baseURL), token);
	await client.callTool({
		name: 'write_note',
		arguments: { path: 'Viagens/Porto.md', content: '# Porto\n\nApanhar o comboio noturno.' }
	});
	await client.callTool({
		name: 'write_note',
		arguments: {
			path: 'Viagens/Lisboa.md',
			content:
				'---\ndescription: O horário do comboio para Lisboa.\nstatus: draft\n---\n# Lisboa\n\nO comboio sai às oito.'
		}
	});
	await client.close();

	await test.step('search finds a note by its words', async () => {
		await page.goto('/search?q=comboio', { waitUntil: 'networkidle' });
		const results = page.getByTestId('search-results');
		await expect(results).toContainText('Porto');
		await expect(results.locator('mark').first()).toContainText('comboio');
	});

	await test.step('a description shows under the title in search and on the note', async () => {
		const results = page.getByTestId('search-results');
		await expect(results.getByTestId('search-description')).toHaveCount(1);
		await expect(results.getByTestId('search-description')).toHaveText(
			'O horário do comboio para Lisboa.'
		);
		await page.goto('/notes/Viagens/Lisboa.md', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('note-description')).toHaveText(
			'O horário do comboio para Lisboa.'
		);
		await page.getByTestId('note-properties').locator('summary').click();
		await expect(page.getByTestId('note-properties')).toContainText('draft');
		await expect(page.getByTestId('note-properties')).not.toContainText('description');
		await page.goto('/notes/Viagens/Porto.md', { waitUntil: 'networkidle' });
		await expect(page.getByTestId('note-description')).toHaveCount(0);
	});

	await test.step('export the notebook as a zip and one note as markdown', async () => {
		await page.goto('/settings/data', { waitUntil: 'networkidle' });
		const download = page.waitForEvent('download');
		await page.getByTestId('export-zip').click();
		const files = Object.keys(
			unzipSync(new Uint8Array(await readFile(await (await download).path())))
		);
		expect(files.some((f) => f.endsWith('/Viagens/Porto.md'))).toBe(true);
		// Only a form post from the site builds the zip: no GET, and no post from another site.
		expect((await page.request.get('/export/notebook.zip')).status()).toBe(405);
		const crossSite = await page.request.post('/export/notebook.zip', {
			headers: { origin: 'https://elsewhere.example' }
		});
		expect(crossSite.status()).toBe(403);

		const one = await page.request.get('/export/note/Viagens/Porto.md');
		expect(await one.text()).toContain('comboio noturno');
	});

	await test.step('import a zip of markdown notes', async () => {
		await page.goto('/settings/data', { waitUntil: 'networkidle' });
		const zip = zipSync({
			'vault/Receitas/Bolo.md': strToU8('# Bolo\n\nFarinha e ovos.'),
			'vault/foto.jpg': new Uint8Array([1, 2, 3])
		});
		await page.getByTestId('import-file').setInputFiles({
			name: 'vault.zip',
			mimeType: 'application/zip',
			buffer: Buffer.from(zip)
		});
		await page.getByTestId('import-submit').click();
		// In the page; the same text is also read out through the live region.
		await expect(
			page.locator('main').getByText('1 new, 0 replaced, 0 kept as they were.')
		).toBeVisible();
		await expect(page.getByTestId('live-region')).toContainText('1 new, 0 replaced');
		await page.goto('/notes/Receitas/Bolo.md');
		await expect(page.getByTestId('note-content')).toContainText('Farinha e ovos.');
	});
});
