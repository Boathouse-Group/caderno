/**
 * The notes view refreshes itself while its tab is open: it checks at once when the tab comes
 * back (visible again, or focused), and at a fixed interval while the tab is visible. A check is
 * one cheap request for a stamp of what the person can see; the page reloads its data only when
 * the stamp changes. No check runs while a dialog is open or a form post is pending, so nothing
 * changes under the person's hands.
 */

/** The layout's dependency: the tree and the lists of the notebook view. */
export const NOTEBOOK_DEPENDENCY = 'app:notebook';
/** The note page's own dependency, invalidated only while the note is not being edited. */
export const NOTE_DEPENDENCY = 'app:note';

/** Coming back to the tab checks at once; this only serves someone who watches without touching the page. */
export const REFRESH_INTERVAL_MS = 30_000;
/** Visible and focused often arrive together: one check covers both. */
export const MIN_GAP_MS = 2_000;
/** A post that never settles the page (handled in place) stops holding the checks after this. */
export const POST_PENDING_CAP_MS = 10_000;

/** An open dialog or alert dialog of the design system. */
export const OPEN_DIALOG = '[role="dialog"][data-open], [role="alertdialog"][data-open]';

/** What `/notes-stamp` answers. `note` is there when the request named the open note. */
export interface NotebookStamp {
	stamp: string;
	/** The note at the open note's path now, or null when the person can no longer open one there. */
	note?: { at: NoteAt | null };
}

/**
 * Which note is at a path, its version, and what its marks allow: another id at the same path
 * is another note, and protecting a note changes neither its id nor its version. `path` is the one
 * the person sees now: the address of a note in a shared folder goes on opening it after the folder
 * has a new place or a new name.
 */
export interface NoteAt {
	id: string;
	path: string;
	version: number;
	isProtected: boolean;
	canChange: boolean;
}

/** Whether the note shown, when not being edited, must render again from what a check found. */
export function noteChanged(at: NoteAt, shown: NoteAt): boolean {
	return (
		at.id !== shown.id ||
		at.path !== shown.path ||
		at.version !== shown.version ||
		at.isProtected !== shown.isProtected ||
		at.canChange !== shown.canChange
	);
}

interface EventSource {
	addEventListener(type: string, listener: (event: { target?: unknown }) => void): void;
	removeEventListener(type: string, listener: (event: { target?: unknown }) => void): void;
}

export interface RefreshEnvironment {
	document: EventSource & { readonly visibilityState: string };
	window: EventSource;
	setInterval(run: () => void, ms: number): unknown;
	clearInterval(id: unknown): void;
	now(): number;
}

export interface RefreshOptions {
	check(): Promise<unknown>;
	/** True while nothing may change under the person: a dialog open, a form post pending. */
	paused(): boolean;
	interval?: number;
}

/** Starts the checks and returns the function that stops them. */
export function startRefresh(env: RefreshEnvironment, options: RefreshOptions): () => void {
	const interval = options.interval ?? REFRESH_INTERVAL_MS;
	let timer: unknown = null;
	let running = false;
	let last = -Infinity;

	const visible = () => env.document.visibilityState === 'visible';

	function run() {
		if (running || !visible() || options.paused()) return;
		const now = env.now();
		if (now - last < MIN_GAP_MS) return;
		last = now;
		running = true;
		options
			.check()
			.catch(() => {
				// Offline or signed out: the next check tries again.
			})
			.finally(() => {
				running = false;
			});
	}

	function startTimer() {
		if (timer === null) timer = env.setInterval(run, interval);
	}

	function stopTimer() {
		if (timer !== null) env.clearInterval(timer);
		timer = null;
	}

	function onVisibility() {
		if (visible()) {
			// The interval starts again from this check.
			stopTimer();
			startTimer();
			run();
		} else {
			stopTimer();
		}
	}

	env.document.addEventListener('visibilitychange', onVisibility);
	env.window.addEventListener('focus', run);
	if (visible()) startTimer();

	return () => {
		stopTimer();
		env.document.removeEventListener('visibilitychange', onVisibility);
		env.window.removeEventListener('focus', run);
	};
}

export interface PostTracker {
	/** A form post left and the page has not taken its answer yet. */
	pending(): boolean;
	/** The page changed: the post, if any, has its answer. */
	settled(): void;
	stop(): void;
}

/**
 * Marks a form whose post, with scripts, the page handles in place and changes nothing on the
 * server (the sidebar toggle, the text size): it never holds the checks, since no change of the
 * page would settle it.
 */
export const IN_PLACE_ATTRIBUTE = 'data-in-place';

function isPost(target: unknown): boolean {
	const form = target as { method?: unknown; hasAttribute?: (name: string) => boolean } | null;
	const method = form?.method;
	if (typeof method !== 'string' || method.toLowerCase() !== 'post') return false;
	return !form?.hasAttribute?.(IN_PLACE_ATTRIBUTE);
}

/**
 * Notices form posts. Every post the page handles ends in a change of the page (its data, its
 * form result, an error or a navigation), which calls `settled`.
 */
export function trackPosts(env: Pick<RefreshEnvironment, 'document' | 'now'>): PostTracker {
	let since: number | null = null;
	const onSubmit = (event: { target?: unknown }) => {
		if (isPost(event.target)) since = env.now();
	};
	env.document.addEventListener('submit', onSubmit);
	return {
		pending: () => since !== null && env.now() - since < POST_PENDING_CAP_MS,
		settled: () => {
			since = null;
		},
		stop: () => env.document.removeEventListener('submit', onSubmit)
	};
}
