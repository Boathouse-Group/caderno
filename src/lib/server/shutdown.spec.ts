import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import {
	emailSchedulerRunning,
	startEmailScheduler,
	stopEmailScheduler
} from '#lib/server/emails/engine.ts';
import { shutDown, shutDownOnSignal } from './shutdown';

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

describe('shutting down', () => {
	it('stops the scheduler, then closes the database pool, then Sentry', async () => {
		const order: string[] = [];
		await shutDown(steps(order));
		expect(order).toEqual(['scheduler', 'database', 'sentry']);
	});

	it('runs every step when one fails, and without Sentry', async () => {
		const order: string[] = [];
		await shutDown(steps(order, 'database'));
		expect(order).toEqual(['scheduler', 'database', 'sentry']);
		const withoutSentry: string[] = [];
		await shutDown({ ...steps(withoutSentry), closeSentry: undefined });
		expect(withoutSentry).toEqual(['scheduler', 'database']);
	});

	it("runs once on adapter-node's sveltekit:shutdown, registered once", async () => {
		const emitter = new EventEmitter();
		const closeDatabase = vi.fn(async () => {});
		const run = { stopScheduler: vi.fn(), closeDatabase };
		shutDownOnSignal(run, emitter);
		shutDownOnSignal(run, emitter);
		expect(emitter.listenerCount('sveltekit:shutdown')).toBe(1);
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		emitter.emit('sveltekit:shutdown', 'SIGTERM');
		await vi.waitFor(() => expect(closeDatabase).toHaveBeenCalledOnce());
		expect(run.stopScheduler).toHaveBeenCalledOnce();
	});

	it("stops the email scheduler's timer", () => {
		startEmailScheduler();
		expect(emailSchedulerRunning()).toBe(true);
		stopEmailScheduler();
		expect(emailSchedulerRunning()).toBe(false);
	});
});
