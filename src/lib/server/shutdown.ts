import { logger } from '#lib/server/logger.ts';

/** What keeps the process alive after the server stops taking requests. */
export interface ShutdownSteps {
	/** Stops the timers; resolves once a run already in progress has finished. */
	stopScheduler: () => void | Promise<void>;
	closeDatabase: () => Promise<void>;
	/** Sends what Sentry has queued, when it is configured. */
	closeSentry?: () => Promise<void>;
	/** Sends what PostHog has queued, when it is configured. */
	closePostHog?: () => Promise<void>;
}

/**
 * How long the process may live on after `sveltekit:shutdown` (the server has drained its
 * requests) before it exits by itself, whether a step is still running or something else keeps
 * it open (a socket nobody closed). The Kubernetes grace period is 45 s with a 10 s `preStop`
 * sleep, and `SHUTDOWN_TIMEOUT` (30 s) is the longest drain: 5 s are left, and the steps
 * (the process row at most 1 s, the pools 2 s, then Sentry and PostHog together 2 s) usually
 * take a fraction of that. When all three run to their bounds, the timer ends the process at
 * 4.5 s, before the flush has its full time.
 */
export const EXIT_AFTER_MS = 4500;

/** Runs one step; a failing step is logged and the others still run. */
async function attempt(name: string, step: (() => void | Promise<void>) | undefined) {
	try {
		await step?.();
	} catch (err) {
		logger.warn({ err, step: name }, 'shutdown step failed');
	}
}

/**
 * Closes the database pool and then Sentry and PostHog side by side, after the scheduler has
 * stopped, so that the process can exit by itself. `schedulerStopped` is the scheduler's own stop when the signal
 * started it earlier; without it the scheduler stops first.
 */
export async function shutDown(
	steps: ShutdownSteps,
	schedulerStopped: Promise<void> = attempt('scheduler', steps.stopScheduler)
): Promise<void> {
	logger.info('shutting down');
	await schedulerStopped;
	await attempt('database', steps.closeDatabase);
	await Promise.all([attempt('sentry', steps.closeSentry), attempt('posthog', steps.closePostHog)]);
}

export interface ShutdownOptions {
	/** Where the signals and `sveltekit:shutdown` come from. */
	target?: NodeJS.EventEmitter;
	/** Signals on which the scheduler stops at once, without waiting for the server to drain. */
	signals?: readonly NodeJS.Signals[];
	/** Called when the process is still alive `EXIT_AFTER_MS` after `sveltekit:shutdown`. */
	exit?: (code: number) => void;
}

const registered = new WeakSet<NodeJS.EventEmitter>();

/**
 * Stops the email scheduler as soon as one of `signals` arrives, so no tick starts or sends
 * while adapter-node drains the open requests (up to SHUTDOWN_TIMEOUT), and runs the rest once
 * adapter-node has closed the server and emitted `sveltekit:shutdown`: the database pool,
 * Sentry and PostHog close. An unref'd timer, set at that moment, ends the process `EXIT_AFTER_MS` later
 * if a step is stuck or something else still holds it open (code 1 when a step had not
 * finished). Without it the scheduler's timer and the pool keep the process running until the
 * platform kills it. Pass the signals only where adapter-node runs, since a listener for a
 * signal replaces the default exit.
 */
export function shutDownOnSignal(steps: ShutdownSteps, options: ShutdownOptions = {}): void {
	const { target = process, signals = [], exit = (code) => process.exit(code) } = options;
	if (registered.has(target)) return;
	registered.add(target);

	let schedulerStopped: Promise<void> | undefined;
	const stopScheduler = () => (schedulerStopped ??= attempt('scheduler', steps.stopScheduler));

	for (const signal of signals) target.once(signal, () => void stopScheduler());
	target.once('sveltekit:shutdown', () => {
		let finished = false;
		setTimeout(() => {
			if (!finished) logger.warn('shutdown steps still running, exiting');
			exit(finished ? 0 : 1);
		}, EXIT_AFTER_MS).unref();
		void shutDown(steps, stopScheduler()).then(() => {
			finished = true;
		});
	});
}
