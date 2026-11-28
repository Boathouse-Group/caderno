import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { createConfirm } from '@ui-sdk/svelte/alert-dialog';
import '../routes/layout.css';
import type { Question } from './confirm.ts';
import Harness from './confirm-harness.test.svelte';

// A file of its own: ui-sdk reads the csp-nonce tag once per document.
it('keeps the theme above ui-sdk when the library adds its CSS as constructed style sheets', async () => {
	// With this tag and no nonce, the library adopts style sheets, which come after every sheet of
	// the page: only the layer declared first in layout.css keeps its reset below the theme.
	const meta = document.createElement('meta');
	meta.setAttribute('property', 'csp-nonce');
	document.head.append(meta);
	const ask = createConfirm<Question>();
	await render(Harness, { ask });
	void ask({
		title: 'Delete for good?',
		description: 'The note "Plan" and its history are gone for good.',
		action: 'Delete for good'
	});
	const dialog = page.getByRole('alertdialog');
	await expect.element(dialog).toBeVisible();
	expect(document.adoptedStyleSheets.length).toBeGreaterThan(0);
	const style = getComputedStyle(dialog.element());
	expect(style.borderTopWidth).toBe('1px');
	expect(style.backgroundColor).toBe('rgb(255, 255, 255)');
	expect(parseFloat(style.paddingTop)).toBeGreaterThanOrEqual(24);
});
