/**
 * One polite live region for the whole app, rendered by the root layout. Messages that appear
 * after the page has loaded (a save, a delete, a copied link) are read out through it, since
 * screen readers often miss a live region that is added to the page together with its text.
 */
let text = $state('');
let ready = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export const live = {
	get text() {
		return text;
	}
};

/** Called once by the root layout when the first page has hydrated. */
export function liveRegionReady(): void {
	ready = true;
}

/** Reads a message out. Does nothing during the first render, which the reader reads anyway. */
export function announce(message: string): void {
	if (!ready || !message.trim()) return;
	// Emptying the region first makes the same message read out again.
	text = '';
	clearTimeout(timer);
	timer = setTimeout(() => (text = message.trim()), 100);
}
