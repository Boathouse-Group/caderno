import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import {
	emailSchedulerRunning,
	startEmailScheduler,
	stopEmailScheduler,
	TICK_STOP_WAIT_MS
} from '#lib/server/emails/engine.ts';
import { EXIT_AFTER_MS, shutDown, shutDownOnSignal } from './shutdown';

function steps(order: string[], failing?: string) {
	const step = (name: string) => () => {
		order.push(name);
		return name === failing ? Promise.reject(new Error(`${name} failed`)) : Promise.resolve();
	};
	return {
		stopScheduler: () => void order.push('scheduler'),
		closeDatabase: step('database'),
		closeSentry: step('sentry')
	};
}

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('shutting down', () => {
	it('stops the scheduler, then closes the database pool, then Sentry', async () => {
		const order: string[] = [];
		await shutDown(steps(order));
		expect(order).toEqual(['scheduler', 'database', 'sentry']);
	});

	it('closes Sentry and PostHog side by side after the pool, each failing on its own', async () => {
		const order: string[] = [];
		let releaseSentry: () => void = () => {};
		const sentryHeld = new Promise<void>((resolve) => (releaseSentry = resolve));
		const done = shutDown({
			...steps(order),
			closeSentry: () => {
				order.push('sentry');
				return sentryHeld;
			},
			closePostHog: () => {
				order.push('posthog');
				return Promise.reject(new Error('posthog failed'));
			}
		});
		// PostHog starts while Sentry is still sending.
		await vi.waitFor(() => expect(order).toEqual(['scheduler', 'database', 'sentry', 'posthog']));
		releaseSentry();
		await done;
	});

	it('runs every step when one fails, and without Sentry', async () => {
		const order: string[] = [];
		await shutDown(steps(order, 'database'));
		expect(order).toEqual(['scheduler', 'database', 'sentry']);
		const withoutScheduler: string[] = [];
		await shutDown({
			...steps(withoutScheduler),
			stopScheduler: () => Promise.reject(new Error('stop failed'))
		});
		expect(withoutScheduler).toEqual(['database', 'sentry']);
		const withoutSentry: string[] = [];
		await shutDown({ ...steps(withoutSentry), closeSentry: undefined });
		expect(withoutSentry).toEqual(['scheduler', 'database']);
	});

	it("waits for the scheduler's stop before it closes the pool", async () => {
		const order: string[] = [];
		let finishTick = () => {};
		const run = {
			...steps(order),
			stopScheduler: () =>
				new Promise<void>((resolve) => {
					finishTick = () => {
						order.push('tick finished');
						resolve();
					};
				})
		};
		const done = shutDown(run);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(order).toEqual([]);
		finishTick();
		await done;
		expect(order).toEqual(['tick finished', 'database', 'sentry']);
	});
});

describe('on a signal', () => {
	it('stops the scheduler at once and closes the rest once the server has drained', async () => {
		const emitter = new EventEmitter();
		const order: string[] = [];
		const exit = vi.fn();
		shutDownOnSignal(steps(order), { target: emitter, signals: ['SIGTERM', 'SIGINT'], exit });
		emitter.emit('SIGTERM', 'SIGTERM');
		await vi.waitFor(() => expect(order).toEqual(['scheduler']));
		// adapter-node is still draining requests: nothing else is closed yet.
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(order).toEqual(['scheduler']);
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		await vi.waitFor(() => expect(order).toEqual(['scheduler', 'database', 'sentry']));
		expect(exit).not.toHaveBeenCalled();
	});

	it('stops the scheduler once for a second signal, and again for none', async () => {
		const emitter = new EventEmitter();
		const stopScheduler = vi.fn();
		const run = { stopScheduler, closeDatabase: vi.fn(async () => {}) };
		shutDownOnSignal(run, { target: emitter, signals: ['SIGTERM', 'SIGINT'], exit: vi.fn() });
		emitter.emit('SIGTERM');
		emitter.emit('SIGINT');
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		await vi.waitFor(() => expect(run.closeDatabase).toHaveBeenCalledOnce());
		expect(stopScheduler).toHaveBeenCalledOnce();
	});

	it('stops the scheduler after the drain when no signal is listened for', async () => {
		const emitter = new EventEmitter();
		const order: string[] = [];
		shutDownOnSignal(steps(order), { target: emitter, exit: vi.fn() });
		expect(emitter.listenerCount('SIGTERM')).toBe(0);
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		await vi.waitFor(() => expect(order).toEqual(['scheduler', 'database', 'sentry']));
	});

	it("runs once on adapter-node's sveltekit:shutdown, registered once", async () => {
		const emitter = new EventEmitter();
		const closeDatabase = vi.fn(async () => {});
		const run = { stopScheduler: vi.fn(), closeDatabase };
		shutDownOnSignal(run, { target: emitter, exit: vi.fn() });
		shutDownOnSignal(run, { target: emitter, exit: vi.fn() });
		expect(emitter.listenerCount('sveltekit:shutdown')).toBe(1);
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		await vi.waitFor(() => expect(closeDatabase).toHaveBeenCalledOnce());
		expect(run.stopScheduler).toHaveBeenCalledOnce();
	});

	it('ends a process that something still holds open once the steps are done, with an unref timer', async () => {
		vi.useFakeTimers();
		const emitter = new EventEmitter();
		const exit = vi.fn();
		const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
		shutDownOnSignal(
			{ stopScheduler: () => {}, closeDatabase: async () => {} },
			{ target: emitter, exit }
		);
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		// Set as soon as the event arrives, not after the steps.
		expect(setTimeoutSpy).toHaveBeenCalledExactlyOnceWith(expect.any(Function), EXIT_AFTER_MS);
		const timer = setTimeoutSpy.mock.results[0].value as NodeJS.Timeout;
		expect(timer.hasRef()).toBe(false);
		await vi.advanceTimersByTimeAsync(EXIT_AFTER_MS - 1);
		expect(exit).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(exit).toHaveBeenCalledExactlyOnceWith(0);
	});

	it('ends the process with code 1 when a step never finishes', async () => {
		vi.useFakeTimers();
		const emitter = new EventEmitter();
		const exit = vi.fn();
		const closeDatabase = vi.fn(async () => {});
		shutDownOnSignal(
			{ stopScheduler: () => new Promise<void>(() => {}), closeDatabase },
			{ target: emitter, exit }
		);
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		await vi.advanceTimersByTimeAsync(EXIT_AFTER_MS);
		expect(exit).toHaveBeenCalledExactlyOnceWith(1);
		expect(closeDatabase).not.toHaveBeenCalled();
	});

	it('closes the pool and Sentry once a stuck email tick is given up on, within the budget', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
		const order: string[] = [];
		let finishTick: () => void = () => {};
		vi.spyOn(db, 'transaction').mockImplementation(
			() =>
				new Promise<never>((resolve) => {
					finishTick = () => resolve(null as never);
				})
		);
		startEmailScheduler();
		await vi.advanceTimersByTimeAsync(60_000);
		const emitter = new EventEmitter();
		const exit = vi.fn();
		shutDownOnSignal(
			{
				stopScheduler: stopEmailScheduler,
				closeDatabase: () => Promise.resolve(void order.push('database')),
				closeSentry: () => Promise.resolve(void order.push('sentry'))
			},
			{ target: emitter, signals: ['SIGTERM'], exit }
		);
		emitter.emit('SIGTERM', 'SIGTERM');
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		await vi.advanceTimersByTimeAsync(TICK_STOP_WAIT_MS - 1);
		expect(order).toEqual([]);
		await vi.advanceTimersByTimeAsync(1);
		expect(order).toEqual(['database', 'sentry']);
		expect(TICK_STOP_WAIT_MS).toBeLessThan(EXIT_AFTER_MS);
		await vi.advanceTimersByTimeAsync(EXIT_AFTER_MS);
		expect(exit).toHaveBeenCalledExactlyOnceWith(0);
		finishTick();
	});
});

describe('the email scheduler', () => {
	it("stops the scheduler's timer", async () => {
		startEmailScheduler();
		expect(emailSchedulerRunning()).toBe(true);
		await stopEmailScheduler();
		expect(emailSchedulerRunning()).toBe(false);
	});

	it('resolves its stop only when a tick in progress has finished', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
		let finishTick: () => void = () => {};
		const transaction = vi.spyOn(db, 'transaction').mockImplementation(
			() =>
				new Promise<never>((resolve) => {
					finishTick = () => resolve(null as never);
				})
		);
		startEmailScheduler();
		await vi.advanceTimersByTimeAsync(60_000);
		expect(transaction).toHaveBeenCalledOnce();
		let stopped = false;
		const stopping = stopEmailScheduler().then(() => {
			stopped = true;
		});
		expect(emailSchedulerRunning()).toBe(false);
		await new Promise((resolve) => setImmediate(resolve));
		expect(stopped).toBe(false);
		finishTick();
		await stopping;
		expect(stopped).toBe(true);
	});

	it('stops after a few seconds when a tick never finishes', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
		let finishTick: () => void = () => {};
		vi.spyOn(db, 'transaction').mockImplementation(
			() =>
				new Promise<never>((resolve) => {
					finishTick = () => resolve(null as never);
				})
		);
		startEmailScheduler();
		await vi.advanceTimersByTimeAsync(60_000);
		let stopped = false;
		const stopping = stopEmailScheduler().then(() => {
			stopped = true;
		});
		await vi.advanceTimersByTimeAsync(TICK_STOP_WAIT_MS - 1);
		expect(stopped).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		await stopping;
		expect(stopped).toBe(true);
		expect(emailSchedulerRunning()).toBe(false);
		finishTick();
	});
});
