import { afterEach, describe, expect, it } from 'vitest';
import type { AfterNavigate, OnNavigate } from '$app/navigation';
import { live, liveRegionReady } from '#lib/components/ui/live.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { NoteArrival } from './arrival.svelte.ts';
import { NOTE_LOADING_DELAY } from './loading.ts';

type Kind = 'link' | 'popstate' | 'enter';

const NOTE_ROUTE = '/(notebook)/notes/[...path]';

function target(url: string, scroll: { x: number; y: number } | null, route: string | null) {
	return { url: new URL(url, location.href), params: {}, route: { id: route }, scroll };
}

function onNavigate(
	type: Kind,
	scroll: { x: number; y: number } | null = null,
	route: string | null = NOTE_ROUTE
): OnNavigate {
	return { type, to: target('/notes/A.md', scroll, route) } as unknown as OnNavigate;
}

function afterNavigate(
	type: Kind,
	url = '/notes/A.md',
	scroll: { x: number; y: number } | null = null
): AfterNavigate {
	return { type, to: target(url, scroll, NOTE_ROUTE) } as unknown as AfterNavigate;
}

/** A page much taller than the window, with a heading far down. */
function tallPage() {
	const page = document.createElement('div');
	page.style.height = '5000px';
	const heading = document.createElement('h2');
	heading.id = 'h-far';
	heading.style.marginTop = '3000px';
	page.append(heading);
	document.body.append(page);
	return page;
}

afterEach(() => {
	document.body.replaceChildren();
	scrollTo(0, 0);
});

describe('NoteArrival', () => {
	it('times one wait from a navigation to a note page to the first HTML of its note', () => {
		const arrival = new NoteArrival();
		expect(arrival.since).toBeNull();
		arrival.navigationOn(true);
		const began = arrival.since;
		expect(arrival.pending).toBe(true);
		expect(began).not.toBeNull();
		// The page is put in place and its note waits: the wait goes on from the same start.
		const note = {};
		arrival.wait(note);
		arrival.navigationOn(false);
		arrival.arrived(afterNavigate('link'));
		expect(arrival.pending).toBe(false);
		expect(arrival.since).toBe(began);
		arrival.placed(note);
		expect(arrival.since).toBeNull();
	});

	it('ends the wait of a navigation to a page whose note needs none, or that has none', () => {
		const arrival = new NoteArrival();
		arrival.navigationOn(true);
		arrival.navigationOn(false);
		arrival.arrived(afterNavigate('link'));
		expect(arrival.since).toBeNull();
	});

	it('ends the wait of a navigation that is superseded or cancelled', () => {
		// SvelteKit clears its pending navigation either way, and `afterNavigate` never runs.
		const arrival = new NoteArrival();
		arrival.navigationOn(true);
		arrival.navigationOn(false);
		expect(arrival.pending).toBe(false);
		expect(arrival.since).toBeNull();
	});

	it('lets the note the navigation replaces leave without ending the wait', () => {
		const arrival = new NoteArrival();
		const first = {};
		const second = {};
		arrival.wait(first);
		arrival.navigationOn(true);
		const began = arrival.since;
		arrival.left(first);
		expect(arrival.since).toBe(began);
		arrival.wait(second);
		arrival.navigationOn(false);
		// A late end of the first note changes nothing.
		arrival.placed(first);
		expect(arrival.since).toBe(began);
		arrival.placed(second);
		expect(arrival.since).toBeNull();
	});

	it('ends a first-load wait that a navigation to the same address crossed', () => {
		const arrival = new NoteArrival();
		const note = {};
		arrival.wait(note);
		arrival.navigationOn(true);
		arrival.navigationOn(false);
		arrival.arrived(afterNavigate('link'));
		// The note still waits for its HTML, and ends the wait when it is in place.
		expect(arrival.since).not.toBeNull();
		arrival.placed(note);
		expect(arrival.since).toBeNull();
	});

	it('returns to the scroll of the history entry once the note is in place', () => {
		const arrival = new NoteArrival();
		const note = {};
		arrival.navigating(onNavigate('popstate', { x: 0, y: 1200 }));
		arrival.wait(note);
		arrival.arrived(afterNavigate('popstate'));
		const page = tallPage();
		arrival.placed(note);
		expect(scrollY).toBe(1200);
		page.remove();
	});

	it('returns to the scroll a reload kept', () => {
		const arrival = new NoteArrival();
		const note = {};
		arrival.wait(note);
		arrival.arrived(afterNavigate('enter', '/notes/A.md', { x: 0, y: 900 }));
		tallPage();
		arrival.placed(note);
		expect(scrollY).toBe(900);
	});

	it('goes to the heading a link names once the note is in place', () => {
		const arrival = new NoteArrival();
		const note = {};
		arrival.navigating(onNavigate('link'));
		arrival.wait(note);
		arrival.arrived(afterNavigate('link', '/notes/A.md#h-far'));
		tallPage();
		arrival.placed(note);
		expect(scrollY).toBeGreaterThan(2000);
	});

	it('places the scroll of an entry once, so a later Back to it is SvelteKit alone', () => {
		const arrival = new NoteArrival();
		const note = {};
		arrival.navigating(onNavigate('popstate', { x: 0, y: 1200 }));
		arrival.wait(note);
		arrival.arrived(afterNavigate('popstate'));
		tallPage();
		arrival.placed(note);
		expect(scrollY).toBe(1200);
		// The reader scrolls on and follows a link to a heading in the note; a Back after it
		// restores the entry's own scroll, and nothing of this object takes part.
		scrollTo({ top: 2000, behavior: 'instant' });
		arrival.placed(note);
		expect(scrollY).toBe(2000);
	});

	it('does not return a later link navigation to the scroll of an earlier Back', () => {
		const arrival = new NoteArrival();
		const first = {};
		arrival.navigating(onNavigate('popstate', { x: 0, y: 1200 }));
		arrival.wait(first);
		arrival.arrived(afterNavigate('popstate'));
		tallPage();
		arrival.placed(first);
		scrollTo({ top: 0, behavior: 'instant' });
		const second = {};
		arrival.navigating(onNavigate('link'));
		arrival.wait(second);
		arrival.arrived(afterNavigate('link', '/notes/B.md'));
		arrival.placed(second);
		expect(scrollY).toBe(0);
	});

	describe('the line that screen readers hear for the wait', () => {
		const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
		const past = NOTE_LOADING_DELAY + 200;

		it('is not read out while the editor is open, and is once the body is in sight again', async () => {
			liveRegionReady();
			const arrival = new NoteArrival();
			const note = {};
			arrival.wait(note);
			arrival.setQuiet(note, true);
			await pause(past);
			expect(live.text).toBe('');
			arrival.setQuiet(note, false);
			await pause(200);
			expect(live.text).toBe(m.notes_loading());
			arrival.placed(note);
			expect(live.text).toBe('');
		});

		it('is read out when the editor closes before the delay ends, with no second line', async () => {
			liveRegionReady();
			const arrival = new NoteArrival();
			const note = {};
			arrival.wait(note);
			arrival.setQuiet(note, true);
			arrival.setQuiet(note, false);
			await pause(past);
			expect(live.text).toBe(m.notes_loading());
			arrival.placed(note);
		});

		it('is not read out for a navigation while the body on screen has the editor open', async () => {
			liveRegionReady();
			const arrival = new NoteArrival();
			const note = {};
			arrival.setQuiet(note, true);
			arrival.navigationOn(true);
			await pause(past);
			expect(live.text).toBe('');
			arrival.navigationOn(false);
		});

		it('is read out for a wait that goes on when the body with the editor open leaves', async () => {
			liveRegionReady();
			const arrival = new NoteArrival();
			const note = {};
			arrival.setQuiet(note, true);
			arrival.navigationOn(true);
			await pause(past);
			arrival.left(note);
			await pause(200);
			expect(live.text).toBe(m.notes_loading());
			arrival.navigationOn(false);
			expect(live.text).toBe('');
		});
	});

	it('leaves the scroll alone for a note that was in place before its navigation ended', () => {
		const arrival = new NoteArrival();
		tallPage();
		scrollTo(0, 300);
		arrival.arrived(afterNavigate('link', '/notes/A.md#h-far'));
		arrival.placed({});
		expect(scrollY).toBe(300);
	});
});
