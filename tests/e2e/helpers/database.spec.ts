import { describe, expect, it } from 'vitest';
import { resetDatabase } from '../../setup/database';
import { e2eDatabaseUrl } from './database';

describe('the end-to-end database', () => {
	it('is a database of its own on the development server', () => {
		const url = new URL(e2eDatabaseUrl());
		expect(url.pathname).toBe('/cais_e2e');
	});

	it('is never reset under a name without its suffix', async () => {
		await expect(resetDatabase('postgres://cais@localhost:5432/cais_dev', '_e2e')).rejects.toThrow(
			'does not end in _e2e'
		);
		await expect(resetDatabase('postgres://cais@localhost:5432/cais_e2e', '_test')).rejects.toThrow(
			'does not end in _test'
		);
		await expect(resetDatabase(undefined, '_e2e')).rejects.toThrow('does not end in _e2e');
	});
});
