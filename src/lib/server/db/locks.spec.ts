import { expect, it } from 'vitest';
import { withAdvisoryLock, withAdvisoryLockIfFree } from './index';

const FIRST = 7_100_499;

it('answers a lock that is free at once while the lock pool is busy', async () => {
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	// Four waits fill the lock pool (Stripe's locks take from it).
	const busy = [1, 2, 3, 4].map((second) => withAdvisoryLock(FIRST, second, () => released));
	try {
		const answer = await Promise.race([
			withAdvisoryLockIfFree(FIRST, 10, () => Promise.resolve('ran')),
			new Promise((resolve) => setTimeout(resolve, 3_000, 'waited for the pool'))
		]);
		expect(answer).toBe('ran');
	} finally {
		release();
		await Promise.all(busy);
	}
});

it('answers null at once when another session holds the lock, and frees it after the run', async () => {
	let release!: () => void;
	const released = new Promise<void>((resolve) => (release = resolve));
	let held!: () => void;
	const taken = new Promise<void>((resolve) => (held = resolve));
	const first = withAdvisoryLockIfFree(FIRST, 20, async () => {
		held();
		await released;
		return 'first';
	});
	await taken;
	expect(await withAdvisoryLockIfFree(FIRST, 20, () => Promise.resolve('second'))).toBeNull();
	release();
	expect(await first).toBe('first');
	expect(await withAdvisoryLockIfFree(FIRST, 20, () => Promise.resolve('third'))).toBe('third');
});
