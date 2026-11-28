import { describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import SourceLink from './SourceLink.svelte';

const GITHUB = 'https://github.com/Boathouse-Group/caderno';
const OTHER = 'https://git.example.org/team/caderno';

describe('SourceLink', () => {
	it('links the configured address with the GitHub mark and a name that says GitHub', async () => {
		await render(SourceLink, { url: GITHUB });
		const link = page.getByRole('link', { name: 'Source code on GitHub' });
		await expect.element(link).toHaveAttribute('href', GITHUB);
		await expect.element(page.getByTestId('site-footer-source-github')).toBeInTheDocument();
		await expect.element(page.getByTestId('site-footer-source-code')).not.toBeInTheDocument();
	});

	it('shows a neutral code icon and a plain name for any other host', async () => {
		await render(SourceLink, { url: OTHER });
		const link = page.getByRole('link', { name: 'Source code', exact: true });
		await expect.element(link).toHaveAttribute('href', OTHER);
		await expect.element(page.getByTestId('site-footer-source-code')).toBeInTheDocument();
		await expect.element(page.getByTestId('site-footer-source-github')).not.toBeInTheDocument();
	});

	it('keeps the visible words in the name when it shows the text', async () => {
		await render(SourceLink, { url: GITHUB, text: true });
		const link = page.getByRole('link', { name: 'Source code on GitHub' });
		await expect.element(link).toHaveTextContent('Source code');
	});
});
