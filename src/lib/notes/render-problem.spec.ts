import { describe, expect, it, vi } from 'vitest';
import { reloadIfOutdated, renderedAt, sizeBucket, type ReloadDeps } from './render-problem.ts';

/** A session storage of one tab. */
function storage() {
	const items = new Map<string, string>();
	return {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		removeItem: (key: string) => void items.delete(key)
	};
}

function deps(over: Partial<ReloadDeps> = {}): ReloadDeps & { reload: ReturnType<typeof vi.fn> } {
	return {
		newRelease: () => Promise.resolve(true),
		storage: storage(),
		address: '/notes/A.md',
		reload: vi.fn(),
		...over
	} as ReloadDeps & { reload: ReturnType<typeof vi.fn> };
}

describe('sizeBucket', () => {
	it('tells the size of a note only as a bucket', () => {
		expect(sizeBucket(0)).toBe('0-10 KB');
		expect(sizeBucket(10 * 1024 - 1)).toBe('0-10 KB');
		expect(sizeBucket(10 * 1024)).toBe('10-50 KB');
		expect(sizeBucket(120 * 1024)).toBe('100-250 KB');
		expect(sizeBucket(400 * 1024)).toBe('250-512 KB');
		expect(sizeBucket(2048 * 1024)).toBe('512+ KB');
	});
});

describe('reloadIfOutdated', () => {
	it('reloads once per address when a newer release is deployed, so it never loops', async () => {
		const tab = deps();
		expect(await reloadIfOutdated(tab)).toBe(true);
		expect(tab.reload).toHaveBeenCalledTimes(1);
		// After the reload the part still does not load: the page shows the plain text.
		expect(await reloadIfOutdated(tab)).toBe(false);
		expect(tab.reload).toHaveBeenCalledTimes(1);
		// Another address of the same tab may reload once too.
		expect(await reloadIfOutdated({ ...tab, address: '/notes/B.md' })).toBe(true);
	});

	it('may reload again after the note rendered at that address', async () => {
		const tab = deps();
		await reloadIfOutdated(tab);
		renderedAt(tab.storage, tab.address);
		expect(await reloadIfOutdated(tab)).toBe(true);
		expect(tab.reload).toHaveBeenCalledTimes(2);
	});

	it('does not reload when the page says no after the check, and leaves no mark', async () => {
		let allowed = true;
		const tab = deps({ allowed: () => allowed });
		// The check takes a moment, and the page changes its mind in the meantime.
		const check = reloadIfOutdated({
			...tab,
			newRelease: async () => {
				await Promise.resolve();
				allowed = false;
				return true;
			}
		});
		expect(await check).toBe(false);
		expect(tab.reload).not.toHaveBeenCalled();
		allowed = true;
		expect(await reloadIfOutdated(tab)).toBe(true);
	});

	it('does not reload without a newer release, without storage, or when the check fails', async () => {
		for (const tab of [
			deps({ newRelease: () => Promise.resolve(false) }),
			deps({ storage: null }),
			deps({ newRelease: () => Promise.reject(new Error('offline')) }),
			deps({
				storage: {
					getItem: () => null,
					setItem: () => {
						throw new Error('quota');
					},
					removeItem: () => undefined
				}
			})
		]) {
			expect(await reloadIfOutdated(tab)).toBe(false);
			expect(tab.reload).not.toHaveBeenCalled();
		}
	});
});
