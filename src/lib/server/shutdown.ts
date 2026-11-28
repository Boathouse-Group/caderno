import { logger } from '#lib/server/logger.ts';

/** What keeps the process alive after the server stops taking requests. */
export interface ShutdownSteps {
	/** Stops the timers; resolves once a run already in progress has finished. */
	stopScheduler: () => void | Promise<void>;
	closeDatabase: () => Promise<void>;
	/** Sends what Sentry has queued, when it is configured. */
	closeSentry?: () => Promise<void>;
}

/**
 * How long the process may live on after the steps have run before it exits by itself. The
 * platform's grace period is the real limit; this only ends a process that something else keeps
 * open (a socket nobody closed) a moment after everything of ours is closed.
 */
export const EXIT_AFTER_MS = 3000;

/** Runs one step; a failing step is logged and the others still run. */
async function attempt(name: string, step: (() => void | Promise<void>) | undefined) {
	try {
		await step?.();
	} catch (err) {
		logger.warn({ err, step: name }, 'shutdown step failed');
	}
}

/**
 * Closes the database pool and then Sentry, after the scheduler has stopped, so that the
 * process can exit by itself. `schedulerStopped` is the scheduler's own stop when the signal
 * started it earlier; without it the scheduler stops first.
 */
export async function shutDown(
	steps: ShutdownSteps,
	schedulerStopped: Promise<void> = attempt('scheduler', steps.stopScheduler)
): Promise<void> {
	logger.info('shutting down');
	await schedulerStopped;
	await attempt('database', steps.closeDatabase);
	await attempt('sentry', steps.closeSentry);
}

export interface ShutdownOptions {
	/** Where the signals and `sveltekit:shutdown` come from. */
	target?: NodeJS.EventEmitter;
	/** Signals on which the scheduler stops at once, without waiting for the server to drain. */
	signals?: readonly NodeJS.Signals[];
	/** Called when the process is still alive `EXIT_AFTER_MS` after the steps. */
	exit?: (code: number) => void;
}

const registered = new WeakSet<NodeJS.EventEmitter>();

/**
 * Stops the email scheduler as soon as one of `signals` arrives, so no tick starts or sends
 * while adapter-node drains the open requests (up to SHUTDOWN_TIMEOUT), and runs the rest once
 * adapter-node has closed the server and emitted `sveltekit:shutdown`: the database pool and
 * Sentry close, and an unref'd timer ends a process that something else still holds open.
 * Without it the scheduler's timer and the pool keep the process running until the platform
 * kills it. Pass the signals only where adapter-node runs, since a listener for a signal
 * replaces the default exit.
 */
export function shutDownOnSignal(steps: ShutdownSteps, options: ShutdownOptions = {}): void {
	const { target = process, signals = [], exit = (code) => process.exit(code) } = options;
	if (registered.has(target)) return;
	registered.add(target);

	let schedulerStopped: Promise<void> | undefined;
	const stopScheduler = () => (schedulerStopped ??= attempt('scheduler', steps.stopScheduler));

	for (const signal of signals) target.once(signal, () => void stopScheduler());
	target.once('sveltekit:shutdown', () => {
		void shutDown(steps, stopScheduler()).then(() => {
			setTimeout(() => exit(0), EXIT_AFTER_MS).unref();
		});
	});
}
