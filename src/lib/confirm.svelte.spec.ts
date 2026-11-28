import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { createConfirm } from '@ui-sdk/svelte/alert-dialog';
import type { SubmitFunction } from '$app/forms';
import { askFirst, type Question } from './confirm.ts';
import Harness from './confirm-harness.test.svelte';

const question = {
	title: 'Delete for good?',
	description: 'The note "Plan" and its history are gone for good.',
	action: 'Delete for good',
	danger: true
};

/** Renders the page's dialog and starts a submission the way `use:enhance` does. */
async function submit() {
	const ask = createConfirm<Question>();
	await render(Harness, { ask });
	const cancel = vi.fn();
	const done = askFirst(ask, question)({ cancel } as unknown as Parameters<SubmitFunction>[0]);
	const dialog = page.getByRole('alertdialog', { name: question.title });
	await expect.element(dialog).toBeVisible();
	return { cancel, done, dialog };
}

describe('askFirst', () => {
	it('names the dialog by its short title and describes it by its description', async () => {
		const { dialog } = await submit();
		await expect.element(dialog).toHaveAccessibleName(question.title);
		await expect.element(dialog).toHaveAccessibleDescription(question.description);
		await userEvent.keyboard('{Escape}');
	});

	it('asks in an alert dialog that starts on Cancel, and a no stops the post', async () => {
		const { cancel, done, dialog } = await submit();
		const no = dialog.getByRole('button', { name: 'Cancel' });
		await expect.element(no).toHaveFocus();
		await no.click();
		await done;
		expect(cancel).toHaveBeenCalledOnce();
		await expect.element(dialog).not.toBeInTheDocument();
	});

	it('lets the post go after a yes, on a button drawn as destructive', async () => {
		const { cancel, done, dialog } = await submit();
		const yes = dialog.getByRole('button', { name: 'Delete for good' });
		await expect.element(yes).toHaveAttribute('data-variant', 'danger');
		await yes.click();
		await done;
		expect(cancel).not.toHaveBeenCalled();
	});

	it('takes Escape as a no', async () => {
		const { cancel, done, dialog } = await submit();
		await userEvent.keyboard('{Escape}');
		await done;
		expect(cancel).toHaveBeenCalledOnce();
		await expect.element(dialog).not.toBeInTheDocument();
	});
});
