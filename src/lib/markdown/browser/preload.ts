import { preloadBrowserRenderer } from './render-in-browser.ts';

/** Without `requestIdleCallback` (Safari), the preload starts this long after the page loaded. */
const FALLBACK_DELAY_MS = 2_000;
/** The latest the preload waits for an idle moment, once the page has loaded. */
const IDLE_TIMEOUT_MS = 5_000;

/** The preload has been asked for in this page life. */
let started = false;

/**
 * Loads the browser renderer's core in the background (decision 0150): once the page has loaded
 * and the browser is idle, it starts the render worker with no job. Runs once per page life.
 * Returns a function that cancels it while it has not run.
 */
export function preloadRendererWhenIdle(): () => void {
	if (started) return () => {};
	let cancel = () => {};
	let ran = false;
	const run = () => {
		ran = true;
		preloadBrowserRenderer();
	};
	const begin = () => {
		started = true;
		if (typeof requestIdleCallback === 'function') {
			const id = requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
			cancel = () => cancelIdleCallback(id);
		} else {
			const id = setTimeout(run, FALLBACK_DELAY_MS);
			cancel = () => clearTimeout(id);
		}
	};
	if (document.readyState === 'complete') {
		begin();
	} else {
		window.addEventListener('load', begin, { once: true });
		cancel = () => window.removeEventListener('load', begin);
	}
	return () => {
		cancel();
		// A preload that was cancelled before it ran can be asked for again.
		if (!ran) started = false;
	};
}
