import { getContext, setContext } from 'svelte';
import { browser } from '$app/env';
import type { AfterNavigate, OnNavigate } from '$app/navigation';
import { announce, clearAnnouncement } from '#lib/components/ui/live.svelte.ts';
import { NOTE_LOADING_DELAY } from './loading.ts';
import { m } from '#lib/paraglide/messages.js';

type Scroll = { x: number; y: number };

/**
 * A note page whose note renders in the browser (decision 0150) is put in place before its
 * HTML. SvelteKit then restores the scroll of a history entry, or follows the heading of a
 * link, on a page that does not hold the note yet. The notebook layout tells this object about
 * each navigation, and the note tells it when it waits for its first HTML and when that HTML is
 * in the page: the scroll SvelteKit could not reach is done then.
 *
 * It also times the loading state of the note's body, which covers the body only. The wait
 * begins when a navigation to a note page begins, or when a note without HTML is put in place,
 * and ends when no navigation is on its way and no note waits. The body on screen and the body
 * of the new page share the start of the wait, so the loading state goes from one to the other
 * with no gap and without a second delay.
 *
 * It holds the line that screen readers hear for the wait: one timer per wait, started with the
 * wait and cleared when it ends, so the line is read out once however many bodies the wait passes
 * through.
 */
export class NoteArrival {
	/** A navigation to a page that renders a note is on its way. */
	pending = $state(false);
	/** When the wait began, in `performance.now()` ms; null while nothing waits. */
	#since = $state<number | null>(null);
	/** The timer of this wait's announcement; undefined once it ran or while nothing waits. */
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** This wait's line was read out, or the focus move said it. */
	#said = false;
	/** The scroll a move through the history returns to, from `onNavigate`. */
	#popped: Scroll | null = null;
	/** What the navigation that brought the waiting note asks for, once its HTML is in place. */
	#pending: { url: URL; scroll: Scroll | null } | null = null;
	/** The note that waits, so that the one it replaces cannot end its wait. */
	#note: object | null = null;
	/** The note whose body is out of sight (the editor is open); the wait is not read out. */
	#quiet: object | null = null;

	get since(): number | null {
		return this.#since;
	}

	/**
	 * `note`'s body is out of sight (the editor is open) or in sight again. While it is out of
	 * sight the wait is not read out, and a wait that is still on when it comes back is, once.
	 */
	setQuiet(note: object, quiet: boolean): void {
		if (quiet) {
			if (this.#quiet === note) return;
			this.#quiet = note;
			clearAnnouncement(m.notes_loading());
		} else if (this.#quiet === note) {
			this.#quiet = null;
			// The timer of the wait ran while nothing was read out.
			if (this.#since !== null && this.#timer === undefined) this.#say();
		}
	}

	#say(): void {
		if (this.#said || this.#quiet !== null) return;
		this.#said = true;
		announce(m.notes_loading());
	}

	/** Called from the layout with whether a navigation to a note page is on its way. */
	navigationOn(on: boolean): void {
		this.pending = on;
		this.#sync();
	}

	/** Called from `onNavigate`, before the new page is put in place. */
	navigating(navigation: OnNavigate): void {
		this.#popped = navigation.type === 'popstate' ? (navigation.to?.scroll ?? null) : null;
	}

	/** The page views so far: one per navigation that ended, the first load included. */
	view = 0;

	/** Called from `afterNavigate`, after SvelteKit restored the scroll and the focus. */
	arrived(navigation: AfterNavigate): void {
		this.view++;
		if (!this.#note || !navigation.to) {
			// No note on the new page waits: its HTML was there at once, or it has none.
			this.#pending = null;
			return;
		}
		// A first load or a reload gives the scroll SvelteKit kept for the entry, if any.
		const scroll =
			navigation.type === 'popstate'
				? this.#popped
				: navigation.type === 'enter'
					? navigation.to.scroll
					: null;
		this.#pending = { url: navigation.to.url, scroll };
	}

	/** `note` waits for its first HTML. */
	wait(note: object): void {
		this.#note = note;
		this.#sync();
	}

	/** The HTML of `note` is in the page: the scroll of its navigation happens now, once. */
	placed(note: object): void {
		if (this.#note !== note) return;
		this.#note = null;
		this.#sync();
		const pending = this.#pending;
		this.#pending = null;
		if (pending) scrollAfter(pending.url, pending.scroll);
	}

	/** `note` left the page. A navigation that is on its way keeps its wait. */
	left(note: object): void {
		this.setQuiet(note, false);
		if (this.#note !== note) return;
		this.#note = null;
		this.#pending = null;
		this.#sync();
	}

	/** The loading state took the focus, which says the line: the live region stays quiet. */
	spoken(): void {
		this.#said = true;
		clearAnnouncement(m.notes_loading());
	}

	#sync(): void {
		const waits = this.pending || this.#note !== null;
		if (waits && this.#since === null) {
			this.#since = performance.now();
			this.#said = false;
			if (browser) {
				this.#timer = setTimeout(() => {
					this.#timer = undefined;
					this.#say();
				}, NOTE_LOADING_DELAY);
			}
		} else if (!waits && this.#since !== null) {
			this.#since = null;
			clearTimeout(this.#timer);
			this.#timer = undefined;
			clearAnnouncement(m.notes_loading());
		}
	}
}

/**
 * What SvelteKit does after a navigation: the history entry's scroll, else the element the
 * address's fragment names, with the keyboard's starting point there too. A navigation without
 * either already went to the top. The scroll is instant, whatever the app's smooth scrolling
 * says: a place far down a long note is reached at once.
 */
function scrollAfter(url: URL, scroll: Scroll | null): void {
	if (scroll && (scroll.x !== 0 || scroll.y !== 0)) {
		scrollTo({ left: scroll.x, top: scroll.y, behavior: 'instant' });
		return;
	}
	const id = url.hash.slice(1);
	const element = id ? document.getElementById(decodeURIComponent(id)) : null;
	if (!element) return;
	element.scrollIntoView({ behavior: 'instant' });
	if (document.activeElement !== document.body) return;
	// Sets the sequential focus starting point without leaving a tabindex behind.
	const tabindex = element.getAttribute('tabindex');
	element.tabIndex = -1;
	element.focus({ preventScroll: true });
	if (tabindex === null) element.removeAttribute('tabindex');
	else element.setAttribute('tabindex', tabindex);
}

/** The context key of the notebook layout's `NoteArrival`. */
export const NOTE_ARRIVAL = Symbol('note-arrival');

export function provideNoteArrival(): NoteArrival {
	return setContext(NOTE_ARRIVAL, new NoteArrival());
}

export function useNoteArrival(): NoteArrival | undefined {
	return getContext<NoteArrival | undefined>(NOTE_ARRIVAL);
}
