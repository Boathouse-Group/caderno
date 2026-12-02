import { m } from '#lib/paraglide/messages.js';
import type { Locale } from '#lib/paraglide/runtime.js';

function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * A note as plain text, its line breaks kept, under a notice that says why: the page shows it
 * when the note cannot be formatted in time, on the server or in the browser.
 */
export function plainNoteHtml(content: string, locale?: Locale): string {
	const notice = m.notes_render_fallback({}, locale ? { locale } : undefined);
	return (
		`<p class="note-render-fallback" role="note">${escapeHtml(notice)}</p>` +
		`<div class="note-plain">${escapeHtml(content)}</div>`
	);
}
