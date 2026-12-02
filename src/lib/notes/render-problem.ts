/**
 * What the note page does when the browser could not render a note (decision 0150): a report
 * to Sentry, and, when a part did not load, a reload if a newer release replaced the one the
 * tab runs.
 */
import type { RenderPhase } from '#lib/markdown/browser/render-in-browser.ts';

/** A render that did not end with HTML, as Sentry gets it: never the path or the text. */
export interface RenderProblem {
	status: 'timed-out' | 'failed';
	phase: RenderPhase;
	/** The size of the note's text, in buckets (`sizeBucket`). */
	size: string;
	/** The name of the error that threw in the worker; never its message. */
	error?: string;
}

/** The upper ends of the size buckets, in KB of text. */
const BUCKETS_KB = [10, 50, 100, 250, 512];

/** The size of a note's text as a bucket, so a report never tells the exact size. */
export function sizeBucket(chars: number): string {
	const kb = chars / 1024;
	let from = 0;
	for (const to of BUCKETS_KB) {
		if (kb < to) return `${from}-${to} KB`;
		from = to;
	}
	return `${from}+ KB`;
}

/** Reports a problem to Sentry, only when the app has a DSN (decision 0087). Never rejects. */
export async function reportRenderProblem(problem: RenderProblem): Promise<void> {
	try {
		// Read when a problem arrives, so a page without one never needs the public environment.
		const { PUBLIC_SENTRY_DSN } = await import('$app/env/public');
		if (!PUBLIC_SENTRY_DSN) return;
		const { captureNoteRender } = await import('#lib/sentry/browser.ts');
		captureNoteRender(problem);
	} catch {
		// Without the report the page still shows the plain text.
	}
}

/** The key, per address, that marks a reload for a new release in this tab's session. */
const RELOAD_KEY = 'note-render-reload';

export interface ReloadDeps {
	/** Whether a newer release than the tab's is deployed (SvelteKit's `updated.check`). */
	newRelease: () => Promise<boolean>;
	/** The tab's session storage; null when the browser blocks it. */
	storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
	/** The page's address, without the fragment. */
	address: string;
	reload: () => void;
	/** Asked once the check ends, as the last step before a reload; false: the page stays. */
	allowed?: () => boolean;
}

/**
 * After a part of the renderer did not load: when a newer release is deployed, the tab still
 * runs the old one, whose files are gone. Reloads the page then, once per address in the tab's
 * session, so it can never loop; answers whether it reloads. Without storage it never reloads,
 * and neither when `allowed` says no after the check.
 */
export async function reloadIfOutdated(deps: ReloadDeps): Promise<boolean> {
	const key = `${RELOAD_KEY}:${deps.address}`;
	try {
		if (!deps.storage || deps.storage.getItem(key) !== null) return false;
		if (!(await deps.newRelease())) return false;
		if (deps.allowed && !deps.allowed()) return false;
		deps.storage.setItem(key, '1');
	} catch {
		return false;
	}
	deps.reload();
	return true;
}

/** A note rendered at this address: a later release may reload it again. */
export function renderedAt(storage: ReloadDeps['storage'], address: string): void {
	try {
		storage?.removeItem(`${RELOAD_KEY}:${address}`);
	} catch {
		// Storage blocked: there is no mark to clear.
	}
}

/** The tab's session storage, or null when the browser blocks it. */
function sessionStore(): Storage | null {
	try {
		return window.sessionStorage;
	} catch {
		return null;
	}
}

/** The page's address without the fragment. */
function address(): string {
	return `${location.pathname}${location.search}`;
}

/** `reloadIfOutdated` for this page; `allowed` as in `ReloadDeps`. Never rejects. */
export async function reloadPageIfOutdated(allowed?: () => boolean): Promise<boolean> {
	try {
		const { updated } = await import('$app/state');
		return await reloadIfOutdated({
			newRelease: () => updated.check(),
			storage: sessionStore(),
			address: address(),
			reload: () => location.reload(),
			allowed
		});
	} catch {
		return false;
	}
}

/** `renderedAt` for this page. */
export function renderedHere(): void {
	renderedAt(sessionStore(), address());
}
