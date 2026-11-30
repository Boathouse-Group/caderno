/**
 * Passkeys in the email field's autofill (WebAuthn conditional mediation) on the sign-in page.
 *
 * One conditional request at a time, and none while the page does something else: the email
 * post, the code step and the explicit passkey button stop it. Each request asks the server
 * for a challenge, which writes one short-lived `verification` row, so a request starts only
 * after hydration, when the email step is idle again after something the person did, and once
 * more after its challenge expired, at the first sign that the person is on the page.
 */

/**
 * How long Better Auth's passkey plugin keeps an authentication challenge (its cookie and its
 * `verification` row), in seconds. `src/lib/server/passkey-autofill.spec.ts` checks the plugin.
 */
export const PASSKEY_CHALLENGE_SECONDS = 300;

/** How long before the challenge expires a waiting request is ended. */
export const EXPIRY_MARGIN_MS = 30_000;

/**
 * How long the email step must stay idle before a request starts: the page settles first, so
 * an email post that turns into the code step does not start and end one in between.
 */
export const SETTLE_MS = 250;

/** How often, and how many times, a stop aborts a ceremony that has not ended yet. */
export const CANCEL_RETRY_MS = 25;
const CANCEL_TRIES = 40;

/** How a stop ended: a passkey from the suggestions signed in, or nothing happened. */
export type StopOutcome = 'signed-in' | 'stopped';

export interface PasskeyAutofillDeps<Options, Credential> {
	/** Whether the browser offers passkeys in autofill. Asked once. */
	supported(): Promise<boolean>;
	/** The server's challenge and options, or null when they could not be had. */
	requestOptions(): Promise<Options | null>;
	/** The conditional ceremony; it rejects when it ends without a passkey. */
	ceremony(options: Options): Promise<Credential>;
	/** Aborts the browser's waiting ceremony. */
	cancelCeremony(): void;
	/** Sends the passkey's answer to the server: true when it signed in. */
	verify(credential: Credential): Promise<boolean>;
	/** Signed in: the page continues as after the button. */
	onSignedIn(): void;
	/** The server refused the passkey picked in the suggestions. */
	onFailed(): void;
	/** Calls `callback` once at the first sign of the person on the page; returns a cancel. */
	onPerson(callback: () => void): () => void;
	now(): number;
	setTimer(callback: () => void, ms: number): unknown;
	clearTimer(timer: unknown): void;
}

export interface PasskeyAutofill {
	/** The email step is idle: a request may run. */
	resume(): void;
	/** Something else takes over; resolves once nothing is in flight any more. */
	stop(): Promise<StopOutcome>;
	/** The page goes away. */
	destroy(): void;
}

type RunEnd = 'signed-in' | 'failed' | 'quiet' | 'stopped';

interface Run {
	phase: 'options' | 'ceremony' | 'verifying';
	stopped: boolean;
	ended: boolean;
	done: Promise<RunEnd>;
}

export function createPasskeyAutofill<Options, Credential>(
	deps: PasskeyAutofillDeps<Options, Credential>
): PasskeyAutofill {
	let wanted = false;
	/** Signed in, unsupported or destroyed: nothing starts any more. */
	let finished = false;
	let signedIn = false;
	let run: Run | null = null;
	let lastStart = 0;
	let settleTimer: unknown = null;
	let waitTimer: unknown = null;
	let cancelPerson: (() => void) | null = null;
	let support: Promise<boolean> | null = null;

	function clearWaits() {
		if (settleTimer !== null) deps.clearTimer(settleTimer);
		if (waitTimer !== null) deps.clearTimer(waitTimer);
		settleTimer = waitTimer = null;
		cancelPerson?.();
		cancelPerson = null;
	}

	function delay(ms: number): Promise<void> {
		return new Promise((resolve) => deps.setTimer(resolve, ms));
	}

	async function start() {
		if (!wanted || finished || run) return;
		support ??= deps.supported().catch(() => false);
		if (!(await support)) {
			finished = true;
			return;
		}
		if (!wanted || finished || run) return;
		lastStart = deps.now();
		const current: Run = {
			phase: 'options',
			stopped: false,
			ended: false,
			done: Promise.resolve<RunEnd>('quiet')
		};
		current.done = perform(current).then((end) => {
			current.ended = true;
			return end;
		});
		run = current;
		const end = await current.done;
		run = null;
		after(end);
	}

	async function perform(current: Run): Promise<RunEnd> {
		const options = await deps.requestOptions().catch(() => null);
		if (current.stopped) return 'stopped';
		if (options === null) return 'quiet';
		current.phase = 'ceremony';
		// End the request before its challenge expires: a passkey picked later would fail.
		const left = PASSKEY_CHALLENGE_SECONDS * 1000 - EXPIRY_MARGIN_MS - (deps.now() - lastStart);
		const expiry = deps.setTimer(() => deps.cancelCeremony(), Math.max(left, 0));
		let credential: Credential;
		try {
			credential = await deps.ceremony(options);
		} catch {
			return current.stopped ? 'stopped' : 'quiet';
		} finally {
			deps.clearTimer(expiry);
		}
		if (current.stopped) return 'stopped';
		current.phase = 'verifying';
		if (await deps.verify(credential).catch(() => false)) {
			signedIn = finished = true;
			deps.onSignedIn();
			return 'signed-in';
		}
		deps.onFailed();
		return 'failed';
	}

	function after(end: RunEnd) {
		if (!wanted || finished) return;
		if (end === 'stopped' || end === 'failed') {
			// Back to idle after something the person did: the field offers passkeys again.
			void start();
			return;
		}
		// The challenge expired, or the browser or the server ended the request: the next one
		// waits for the challenge's lifetime and then for the person.
		const wait = () => {
			waitTimer = null;
			cancelPerson = deps.onPerson(() => {
				cancelPerson = null;
				void start();
			});
		};
		const left = lastStart + PASSKEY_CHALLENGE_SECONDS * 1000 - EXPIRY_MARGIN_MS - deps.now();
		if (left > 0) waitTimer = deps.setTimer(wait, left);
		else wait();
	}

	function resume() {
		if (wanted || finished) return;
		wanted = true;
		settleTimer = deps.setTimer(() => {
			settleTimer = null;
			void start();
		}, SETTLE_MS);
	}

	async function stop(): Promise<StopOutcome> {
		wanted = false;
		clearWaits();
		const current = run;
		if (!current) return signedIn ? 'signed-in' : 'stopped';
		current.stopped = true;
		// A ceremony registers its abort signal a moment after it starts, so abort until it has
		// ended. A request still asking for options ends by itself once they arrive, before any
		// ceremony, so its challenge cookie never replaces the one of what comes next.
		for (let i = 0; i < CANCEL_TRIES && !current.ended; i++) {
			if (current.phase === 'ceremony') deps.cancelCeremony();
			await Promise.race([current.done, delay(CANCEL_RETRY_MS)]);
		}
		return (await current.done) === 'signed-in' ? 'signed-in' : 'stopped';
	}

	function destroy() {
		void stop();
		finished = true;
	}

	return { resume, stop, destroy };
}
