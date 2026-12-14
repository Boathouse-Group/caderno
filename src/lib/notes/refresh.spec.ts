import { describe, expect, it } from 'vitest';
import {
	IN_PLACE_ATTRIBUTE,
	MIN_GAP_MS,
	noteChanged,
	POST_PENDING_CAP_MS,
	REFRESH_INTERVAL_MS,
	startRefresh,
	trackPosts,
	type RefreshEnvironment
} from './refresh.ts';

type Listener = (event: { target?: unknown }) => void;

/** A document, a window and timers driven by hand. */
function fakeEnvironment() {
	let now = 1_000_000;
	const listeners = new Map<string, Set<Listener>>();
	const source = (prefix: string) => ({
		addEventListener: (type: string, l: Listener) => {
			const key = `${prefix}:${type}`;
			if (!listeners.has(key)) listeners.set(key, new Set());
			listeners.get(key)!.add(l);
		},
		removeEventListener: (type: string, l: Listener) =>
			listeners.get(`${prefix}:${type}`)?.delete(l)
	});
	const timers = new Map<number, { run: () => void; ms: number; next: number }>();
	let ids = 0;
	const document = { ...source('document'), visibilityState: 'visible' };
	const env: RefreshEnvironment = {
		document,
		window: source('window'),
		setInterval: (run, ms) => {
			timers.set(++ids, { run, ms, next: now + ms });
			return ids;
		},
		clearInterval: (id) => timers.delete(id as number),
		now: () => now
	};
	const fire = (key: string, event: { target?: unknown } = {}) =>
		[...(listeners.get(key) ?? [])].forEach((l) => l(event));
	return {
		env,
		timers,
		listeners,
		/** Moves the clock, running each interval that falls due. */
		advance(ms: number) {
			const end = now + ms;
			for (;;) {
				const due = [...timers.values()].filter((t) => t.next <= end);
				if (due.length === 0) break;
				const first = due.reduce((a, b) => (a.next <= b.next ? a : b));
				now = first.next;
				first.next += first.ms;
				first.run();
			}
			now = end;
		},
		hide() {
			document.visibilityState = 'hidden';
			fire('document:visibilitychange');
		},
		show() {
			document.visibilityState = 'visible';
			fire('document:visibilitychange');
		},
		focus: () => fire('window:focus'),
		submit: (target: unknown) => fire('document:submit', { target })
	};
}

/** Lets the check's promise settle. */
const settle = () => new Promise((r) => setTimeout(r, 0));

function counter() {
	const calls = { n: 0 };
	return {
		calls,
		check: () => {
			calls.n++;
			return Promise.resolve();
		}
	};
}

describe('startRefresh', () => {
	it('checks every interval while the tab is visible', async () => {
		const f = fakeEnvironment();
		const { calls, check } = counter();
		startRefresh(f.env, { check, paused: () => false });
		expect(calls.n).toBe(0);
		f.advance(REFRESH_INTERVAL_MS - 1);
		expect(calls.n).toBe(0);
		f.advance(1);
		expect(calls.n).toBe(1);
		await settle();
		f.advance(REFRESH_INTERVAL_MS * 2);
		expect(calls.n).toBe(2);
	});

	it('stops the timer while the tab is hidden and checks at once when it comes back', async () => {
		const f = fakeEnvironment();
		const { calls, check } = counter();
		startRefresh(f.env, { check, paused: () => false });
		f.hide();
		expect(f.timers.size).toBe(0);
		f.advance(REFRESH_INTERVAL_MS * 5);
		expect(calls.n).toBe(0);
		f.show();
		expect(calls.n).toBe(1);
		await settle();
		// The interval starts again from that check.
		f.advance(REFRESH_INTERVAL_MS - 1);
		expect(calls.n).toBe(1);
		f.advance(1);
		expect(calls.n).toBe(2);
	});

	it('checks at once on focus, once when visible and focused arrive together', async () => {
		const f = fakeEnvironment();
		const { calls, check } = counter();
		startRefresh(f.env, { check, paused: () => false });
		f.focus();
		expect(calls.n).toBe(1);
		await settle();
		f.advance(MIN_GAP_MS);
		f.hide();
		f.show();
		f.focus();
		expect(calls.n).toBe(2);
		await settle();
		f.focus();
		expect(calls.n).toBe(2);
		f.advance(MIN_GAP_MS);
		f.focus();
		expect(calls.n).toBe(3);
	});

	it('never starts a check while one is running', async () => {
		const f = fakeEnvironment();
		let calls = 0;
		let finish: () => void = () => {};
		startRefresh(f.env, {
			check: () => {
				calls++;
				return new Promise<void>((r) => (finish = r));
			},
			paused: () => false
		});
		f.focus();
		f.advance(REFRESH_INTERVAL_MS * 3);
		expect(calls).toBe(1);
		finish();
		await settle();
		f.advance(REFRESH_INTERVAL_MS);
		expect(calls).toBe(2);
	});

	it('checks nothing while paused: a dialog open or a post pending', () => {
		const f = fakeEnvironment();
		const { calls, check } = counter();
		let paused = true;
		startRefresh(f.env, { check, paused: () => paused });
		f.advance(REFRESH_INTERVAL_MS * 3);
		f.focus();
		f.hide();
		f.show();
		expect(calls.n).toBe(0);
		paused = false;
		f.advance(REFRESH_INTERVAL_MS);
		expect(calls.n).toBe(1);
	});

	it('checks nothing while hidden, even on focus, and a failed check does not stop the next', async () => {
		const f = fakeEnvironment();
		let calls = 0;
		startRefresh(f.env, {
			check: () => {
				calls++;
				return Promise.reject(new Error('offline'));
			},
			paused: () => false
		});
		f.hide();
		f.focus();
		expect(calls).toBe(0);
		f.show();
		await settle();
		f.advance(REFRESH_INTERVAL_MS);
		expect(calls).toBe(2);
	});

	it('removes its timer and listeners when stopped', () => {
		const f = fakeEnvironment();
		const { calls, check } = counter();
		const stop = startRefresh(f.env, { check, paused: () => false });
		stop();
		expect(f.timers.size).toBe(0);
		f.show();
		f.focus();
		f.advance(REFRESH_INTERVAL_MS * 2);
		expect(calls.n).toBe(0);
		expect([...f.listeners.values()].every((s) => s.size === 0)).toBe(true);
	});

	it('starts without a timer when the page opens in a hidden tab', () => {
		const f = fakeEnvironment();
		f.hide();
		startRefresh(f.env, { check: async () => {}, paused: () => false });
		expect(f.timers.size).toBe(0);
	});
});

describe('trackPosts', () => {
	it('is pending from a post until the page changes', () => {
		const f = fakeEnvironment();
		const posts = trackPosts(f.env);
		expect(posts.pending()).toBe(false);
		f.submit({ method: 'get' });
		expect(posts.pending()).toBe(false);
		f.submit({ method: 'POST' });
		expect(posts.pending()).toBe(true);
		posts.settled();
		expect(posts.pending()).toBe(false);
	});

	it('stops holding the checks after the cap, for a post handled in place', () => {
		const f = fakeEnvironment();
		const posts = trackPosts(f.env);
		f.submit({ method: 'post' });
		f.advance(POST_PENDING_CAP_MS - 1);
		expect(posts.pending()).toBe(true);
		f.advance(1);
		expect(posts.pending()).toBe(false);
	});

	it('never holds the checks for the sidebar toggle, which changes only this page', () => {
		const f = fakeEnvironment();
		const posts = trackPosts(f.env);
		const form = {
			method: 'post',
			action: '/notes-sidebar',
			hasAttribute: (name: string) => name === IN_PLACE_ATTRIBUTE
		};
		f.submit(form);
		expect(posts.pending()).toBe(false);
		// Another post on the page still holds them.
		f.submit({ method: 'post', hasAttribute: () => false });
		expect(posts.pending()).toBe(true);
	});

	it('stops listening when stopped', () => {
		const f = fakeEnvironment();
		const posts = trackPosts(f.env);
		posts.stop();
		f.submit({ method: 'post' });
		expect(posts.pending()).toBe(false);
	});
});

describe('noteChanged', () => {
	const shown = { id: 'a', path: '@Obra/a.md', version: 3, isProtected: false, canChange: true };

	it('renders the note again for another note, path or version, or a change of its marks', () => {
		expect(noteChanged({ ...shown }, shown)).toBe(false);
		expect(noteChanged({ ...shown, id: 'b' }, shown)).toBe(true);
		expect(noteChanged({ ...shown, path: 'Projetos/Obra/a.md' }, shown)).toBe(true);
		expect(noteChanged({ ...shown, version: 4 }, shown)).toBe(true);
		expect(noteChanged({ ...shown, isProtected: true }, shown)).toBe(true);
		expect(noteChanged({ ...shown, canChange: false }, shown)).toBe(true);
	});
});
