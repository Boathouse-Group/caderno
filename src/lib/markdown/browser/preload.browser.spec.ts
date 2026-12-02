import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const preload = vi.hoisted(() => vi.fn());
vi.mock('./render-in-browser.ts', () => ({ preloadBrowserRenderer: preload }));

type Idle = (callback: () => void, options?: { timeout: number }) => number;

let copies = 0;

/** A fresh copy of the module (a new address for the browser), so its once-per-page-life mark starts clear. */
async function load() {
	const module = (await import(
		/* @vite-ignore */ `./preload.ts?copy=${++copies}`
	)) as typeof import('./preload.ts');
	return module.preloadRendererWhenIdle;
}

beforeEach(() => {
	preload.mockClear();
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('preloadRendererWhenIdle', () => {
	it('starts the renderer in an idle callback once the page has loaded, only once', async () => {
		const idle = vi.fn<Idle>((callback) => {
			setTimeout(callback, 10);
			return 1;
		});
		vi.stubGlobal('requestIdleCallback', idle);
		const preloadWhenIdle = await load();
		preloadWhenIdle();
		expect(preload).not.toHaveBeenCalled();
		vi.advanceTimersByTime(10);
		expect(preload).toHaveBeenCalledTimes(1);
		expect(idle.mock.calls[0][1]).toEqual({ timeout: 5_000 });
		// The notebook layout mounting again in the same page life does not preload again.
		preloadWhenIdle();
		vi.advanceTimersByTime(10_000);
		expect(preload).toHaveBeenCalledTimes(1);
	});

	it('starts after a delay where the browser has no idle callback', async () => {
		vi.stubGlobal('requestIdleCallback', undefined);
		const preloadWhenIdle = await load();
		preloadWhenIdle();
		vi.advanceTimersByTime(1_999);
		expect(preload).not.toHaveBeenCalled();
		vi.advanceTimersByTime(1);
		expect(preload).toHaveBeenCalledTimes(1);
	});

	it('does nothing when it is cancelled before it starts', async () => {
		vi.stubGlobal('requestIdleCallback', undefined);
		const preloadWhenIdle = await load();
		const cancel = preloadWhenIdle();
		cancel();
		vi.advanceTimersByTime(10_000);
		expect(preload).not.toHaveBeenCalled();
	});

	it('preloads in a later mount when the first one left before the idle callback ran', async () => {
		vi.stubGlobal('requestIdleCallback', undefined);
		const preloadWhenIdle = await load();
		// The page has loaded, so the first call is waiting for its idle moment.
		const cancel = preloadWhenIdle();
		vi.advanceTimersByTime(1_000);
		cancel();
		vi.advanceTimersByTime(10_000);
		expect(preload).not.toHaveBeenCalled();
		preloadWhenIdle();
		vi.advanceTimersByTime(2_000);
		expect(preload).toHaveBeenCalledTimes(1);
	});
});
