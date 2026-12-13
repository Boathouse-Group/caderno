import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '../../../routes/layout.css';
import { live, liveRegionReady } from '#lib/components/ui/live.svelte.ts';
import { MAX_NOTE_BYTES, noteBytes } from '#lib/notes/limits.ts';
import NoteEditor from './NoteEditor.svelte';

/** A note of exactly `bytes` bytes, in short lines, with letters of two bytes. */
function note(bytes: number): string {
	const line = `${'é'.repeat(50)}\n`;
	const lines = line.repeat(Math.floor(bytes / noteBytes(line)));
	return lines + 'x'.repeat(bytes - noteBytes(lines));
}

const notice = () => document.querySelector<HTMLElement>('[data-testid="large-note"]');
const area = () => page.getByRole('textbox', { name: 'Note text' });

async function open(value: string) {
	const screen = await render(NoteEditor, { value, label: 'Note text' });
	await expect.element(area()).toBeInTheDocument();
	return screen;
}

/** Longer than the wait before the text is measured again. */
const measured = () => new Promise((resolve) => setTimeout(resolve, 700));

beforeEach(() => {
	liveRegionReady();
});

describe('the notice of a large note', () => {
	it('shows above 64 KB of UTF-8 and not at 64 KB, as the person types', async () => {
		await open(note(65_534));
		await userEvent.click(area());
		await userEvent.keyboard('ab');
		await measured();
		expect(notice()).toBeNull();
		await userEvent.keyboard('c');
		await expect.poll(() => notice()?.textContent).toContain('This note has 65 KB of text.');
		await userEvent.keyboard('{Backspace}');
		await expect.poll(notice).toBeNull();
	});

	it('shows at once for a note that is already large', async () => {
		await open(note(MAX_NOTE_BYTES));
		await expect.poll(() => notice()?.textContent).toContain('This note has 256 KB of text.');
	});

	it('is read out when it appears, and not each time the number changes', async () => {
		const screen = await open(note(65_536));
		await screen.rerender({ value: note(65_537) });
		await expect.poll(() => live.text).toContain('This note has 65 KB of text.');
		await screen.rerender({ value: note(70 * 1024) });
		await expect.poll(() => notice()?.textContent).toContain('This note has 70 KB of text.');
		await measured();
		expect(live.text).toContain('This note has 65 KB of text.');
		expect(notice()?.closest('[role="alert"], [role="status"], [aria-live]')).toBeNull();
	});

	it('opens the advice on splitting in another tab, so the text being edited stays', async () => {
		await open(note(80 * 1024));
		const link = page.getByRole('link', { name: 'How to split a note (opens in a new tab)' });
		await expect.element(link).toHaveAttribute('target', '_blank');
		await expect
			.element(link)
			.toHaveAttribute('href', '/skills/note-conventions#user-content-h-small-notes-and-mocs');
	});
});
