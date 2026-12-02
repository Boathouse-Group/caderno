import { afterEach, describe, expect, it, vi } from 'vitest';
import * as engines from './engines.ts';
import { PartNotLoaded, renderInput } from './render-job.ts';

afterEach(() => {
	vi.restoreAllMocks();
});

const WORDS = { words: { copy: 'Copy', copied: 'Copied' } } as never;

describe('renderInput', () => {
	it('names a part that does not load, so the page can tell it from a failed render', async () => {
		vi.spyOn(engines, 'lacks').mockReturnValue(true);
		vi.spyOn(engines, 'load').mockRejectedValue(new TypeError('import failed'));
		const loading = vi.fn();
		const render = renderInput(
			{ content: 'Energy $E=mc^2$.', context: { path: 'Note.md', notes: new Map() }, words: WORDS },
			loading
		);
		await expect(render).rejects.toBeInstanceOf(PartNotLoaded);
		await expect(render).rejects.toHaveProperty('name', 'PartNotLoaded');
		// The wait for the part ends either way.
		expect(loading.mock.calls).toEqual([[true], [false]]);
	});
});
