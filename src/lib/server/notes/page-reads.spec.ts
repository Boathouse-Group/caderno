import { afterEach, describe, expect, it, vi } from 'vitest';
import * as sharing from '#lib/server/sharing/sharing.ts';
import { siteScope } from './scope';
import * as service from './service';
import { PageReads } from './workspace';

afterEach(() => {
	vi.restoreAllMocks();
});

describe('PageReads', () => {
	it('read the folder flags of a notebook once', async () => {
		const flags = {} as service.FolderFlags;
		const read = vi.spyOn(service, 'folderFlags').mockResolvedValue(flags);
		const reads = new PageReads();
		expect(await Promise.all([reads.folderFlags('u1'), reads.folderFlags('u1')])).toEqual([
			flags,
			flags
		]);
		await reads.folderFlags('u1');
		expect(read).toHaveBeenCalledTimes(1);
	});

	it('forget a failed read, so a later embed of the page reads again', async () => {
		const flags = {} as service.FolderFlags;
		const read = vi
			.spyOn(service, 'folderFlags')
			.mockRejectedValueOnce(new Error('connection lost'))
			.mockResolvedValue(flags);
		const reads = new PageReads();
		await expect(reads.folderFlags('u1')).rejects.toThrow('connection lost');
		await expect(reads.folderFlags('u1')).resolves.toBe(flags);
		expect(read).toHaveBeenCalledTimes(2);
	});

	it('forget failed mounts too', async () => {
		const scope = siteScope('u1');
		const read = vi
			.spyOn(sharing, 'mountsForScope')
			.mockRejectedValueOnce(new Error('connection lost'))
			.mockResolvedValue([]);
		const reads = new PageReads();
		await expect(reads.mounts(scope)).rejects.toThrow('connection lost');
		await expect(reads.mounts(scope)).resolves.toEqual([]);
		expect(read).toHaveBeenCalledTimes(2);
	});
});
