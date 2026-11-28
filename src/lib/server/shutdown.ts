import { logger } from '#lib/server/logger.ts';

/** What keeps the process alive after the server stops taking requests. */
export interface ShutdownSteps {
	stopScheduler: () => void;
	closeDatabase: () => Promise<void>;
	/** Sends what Sentry has queued, when it is configured. */
	closeSentry?: () => Promise<void>;
}

/**
 * Stops the email scheduler, closes the database pool and then Sentry, so that the process can
 * exit by itself. A failing step is logged and the others still run.
 */
export async function shutDown(steps: ShutdownSteps): Promise<void> {
	logger.info('shutting down');
	steps.stopScheduler();
	for (const [name, step] of [
		['database', steps.closeDatabase],
		['sentry', steps.closeSentry]
	] as const) {
		try {
			await step?.();
		} catch (err) {
			logger.warn({ err, step: name }, 'shutdown step failed');
		}
	}
}

const registered = new WeakSet<NodeJS.EventEmitter>();

/**
 * Runs `shutDown` once adapter-node has closed the server after SIGTERM or SIGINT and emits
 * `sveltekit:shutdown`. Without it the scheduler's timer and the pool keep the process running
 * until the platform kills it.
 */
export function shutDownOnSignal(
	steps: ShutdownSteps,
	target: NodeJS.EventEmitter = process
): void {
	if (registered.has(target)) return;
	registered.add(target);
	target.once('sveltekit:shutdown', () => void shutDown(steps));
}
