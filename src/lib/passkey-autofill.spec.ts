import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	CANCEL_RETRY_MS,
	createPasskeyAutofill,
	EXPIRY_MARGIN_MS,
	PASSKEY_CHALLENGE_SECONDS,
	SETTLE_MS,
	type PasskeyAutofill
} from './passkey-autofill.ts';

/** When a waiting request is ended, counted from its start. */
const EXPIRES_MS = PASSKEY_CHALLENGE_SECONDS * 1000 - EXPIRY_MARGIN_MS;

interface Deferred<T> {
	promise: Promise<T>;
	resolve(value: T): void;
	reject(reason: unknown): void;
}

function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	let reject!: (reason: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

/** A browser and a server in memory, with the calls the page's autofill made. */
function harness(options: { supported?: boolean; registerLate?: boolean } = {}) {
	const optionRequests: Deferred<string | null>[] = [];
	const ceremonies: Deferred<string>[] = [];
	const verifications: Deferred<boolean>[] = [];
	const person: (() => void)[] = [];
	let registered: Deferred<string> | null = null;
	const calls = { signedIn: 0, failed: 0, cancels: 0 };
	const autofill: PasskeyAutofill = createPasskeyAutofill<string, string>({
		supported: () => Promise.resolve(options.supported ?? true),
		requestOptions: () => {
			const d = deferred<string | null>();
			optionRequests.push(d);
			return d.promise;
		},
		ceremony: () => {
			const d = deferred<string>();
			ceremonies.push(d);
			// A real ceremony registers its abort signal a moment after it starts.
			if (options.registerLate) setTimeout(() => (registered = d), 1);
			else registered = d;
			return d.promise;
		},
		cancelCeremony: () => {
			calls.cancels++;
			registered?.reject(new Error('aborted'));
			registered = null;
		},
		verify: () => {
			const d = deferred<boolean>();
			verifications.push(d);
			return d.promise;
		},
		onSignedIn: () => calls.signedIn++,
		onFailed: () => calls.failed++,
		onPerson: (callback) => {
			person.push(callback);
			return () => person.splice(person.indexOf(callback), 1);
		},
		now: () => Date.now(),
		setTimer: (callback, ms) => setTimeout(callback, ms),
		clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
	});
	/** The person moves on the page. */
	const showUp = () => person.splice(0).forEach((callback) => callback());
	return { autofill, optionRequests, ceremonies, verifications, person, calls, showUp };
}

/** Lets pending promises and the timers due by now run. */
async function flush(ms = 0) {
	await vi.advanceTimersByTimeAsync(ms);
}

/** Resumes, then answers the request for options: a ceremony waits in the browser. */
async function waiting(h: ReturnType<typeof harness>) {
	h.autofill.resume();
	await flush(SETTLE_MS);
	h.optionRequests.at(-1)!.resolve('options');
	await flush();
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('passkeys in the email field’s autofill', () => {
	it('starts one request after hydration, and only one however often the page resumes it', async () => {
		const h = harness();
		h.autofill.resume();
		h.autofill.resume();
		expect(h.optionRequests).toHaveLength(0);
		await flush(SETTLE_MS);
		h.autofill.resume();
		expect(h.optionRequests).toHaveLength(1);
		h.optionRequests[0].resolve('options');
		await flush(60_000);
		h.autofill.resume();
		expect(h.optionRequests).toHaveLength(1);
		expect(h.ceremonies).toHaveLength(1);
	});

	it('asks the server for nothing where the browser has no passkey autofill', async () => {
		const h = harness({ supported: false });
		h.autofill.resume();
		await flush(SETTLE_MS);
		h.showUp();
		await flush(10 * 60_000);
		expect(h.optionRequests).toHaveLength(0);
	});

	it('starts nothing when the page stops before it settled (an email post at once)', async () => {
		const h = harness();
		h.autofill.resume();
		await flush(SETTLE_MS - 1);
		await h.autofill.stop();
		await flush(10 * 60_000);
		expect(h.optionRequests).toHaveLength(0);
	});

	it('aborts the waiting request when the email is posted, and says nothing', async () => {
		const h = harness();
		await waiting(h);
		const outcome = h.autofill.stop();
		await flush();
		expect(await outcome).toBe('stopped');
		expect(h.calls.cancels).toBeGreaterThan(0);
		await flush(10 * 60_000);
		h.showUp();
		expect(h.optionRequests).toHaveLength(1);
		expect(h.calls.failed).toBe(0);
	});

	it('aborts it for the code step, and starts again when the email field is back', async () => {
		const h = harness();
		await waiting(h);
		await h.autofill.stop();
		h.autofill.resume();
		await flush(SETTLE_MS);
		expect(h.optionRequests).toHaveLength(2);
	});

	it('lets the button go on only once the ceremony has ended, aborting it until it does', async () => {
		const h = harness({ registerLate: true });
		h.autofill.resume();
		await flush(SETTLE_MS);
		h.optionRequests[0].resolve('options');
		// The button comes while the ceremony has not registered its abort signal yet.
		await flush();
		expect(h.ceremonies).toHaveLength(1);
		let ended = false;
		const outcome = h.autofill.stop().then((o) => ((ended = true), o));
		await flush(CANCEL_RETRY_MS * 4);
		expect(ended).toBe(true);
		expect(await outcome).toBe('stopped');
		expect(h.calls.cancels).toBeGreaterThan(1);
	});

	it('waits for a request still asking for options, and starts no ceremony after it', async () => {
		const h = harness();
		h.autofill.resume();
		await flush(SETTLE_MS);
		let ended = false;
		const outcome = h.autofill.stop().then((o) => ((ended = true), o));
		await flush(5_000);
		expect(ended).toBe(false);
		h.optionRequests[0].resolve('options');
		await flush();
		expect(await outcome).toBe('stopped');
		expect(h.ceremonies).toHaveLength(0);
	});

	it('ends the request before its challenge expires and starts one at the person’s next move', async () => {
		const h = harness();
		await waiting(h);
		await flush(EXPIRES_MS - 1_000);
		expect(h.calls.cancels).toBe(0);
		await flush(1_000);
		expect(h.calls.cancels).toBe(1);
		// A page left open makes no new request until someone is there.
		await flush(60 * 60_000);
		expect(h.optionRequests).toHaveLength(1);
		h.showUp();
		h.showUp();
		await flush();
		expect(h.optionRequests).toHaveLength(2);
		expect(h.calls.failed).toBe(0);
	});

	it('waits out the challenge’s lifetime when the browser or the server ended the request', async () => {
		const h = harness();
		await waiting(h);
		h.ceremonies[0].reject(new Error('NotAllowedError'));
		await flush(60_000);
		expect(h.person).toHaveLength(0);
		await flush(EXPIRES_MS);
		h.showUp();
		await flush(SETTLE_MS);
		expect(h.optionRequests).toHaveLength(2);
		h.optionRequests[1].resolve(null);
		await flush();
		h.showUp();
		expect(h.optionRequests).toHaveLength(2);
		expect(h.calls.failed).toBe(0);
	});

	it('signs in with a passkey picked in the suggestions, and then starts nothing', async () => {
		const h = harness();
		await waiting(h);
		h.ceremonies[0].resolve('credential');
		await flush();
		h.verifications[0].resolve(true);
		await flush();
		expect(h.calls.signedIn).toBe(1);
		expect(await h.autofill.stop()).toBe('signed-in');
		h.autofill.resume();
		h.showUp();
		await flush(10 * 60_000);
		expect(h.optionRequests).toHaveLength(1);
	});

	it('says that a refused passkey failed, and offers the suggestions again', async () => {
		const h = harness();
		await waiting(h);
		h.ceremonies[0].resolve('credential');
		await flush();
		h.verifications[0].resolve(false);
		await flush();
		expect(h.calls.failed).toBe(1);
		expect(h.calls.signedIn).toBe(0);
		expect(h.optionRequests).toHaveLength(2);
	});

	it('stops for good when the page goes away', async () => {
		const h = harness();
		await waiting(h);
		h.autofill.destroy();
		await flush(CANCEL_RETRY_MS);
		h.autofill.resume();
		h.showUp();
		await flush(10 * 60_000);
		expect(h.calls.cancels).toBeGreaterThan(0);
		expect(h.optionRequests).toHaveLength(1);
	});
});
