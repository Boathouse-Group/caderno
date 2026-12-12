import { describe, expect, it, vi } from 'vitest';
import { refuseProductionHost, resetDatabase } from '../../setup/database';
import { e2eDatabaseUrl } from './database';

describe('the end-to-end database', () => {
	it('is a database of its own on the development server', () => {
		const url = new URL(e2eDatabaseUrl());
		expect(url.pathname).toBe('/caderno_e2e');
	});

	it('is never reset under a name without its suffix', async () => {
		await expect(
			resetDatabase('postgres://caderno@localhost:5432/caderno_dev', '_e2e')
		).rejects.toThrow('does not end in _e2e');
		await expect(
			resetDatabase('postgres://caderno@localhost:5432/caderno_e2e', '_test')
		).rejects.toThrow('does not end in _test');
		await expect(resetDatabase(undefined, '_e2e')).rejects.toThrow('does not end in _e2e');
	});

	it('is never reset on a server in the production namespace', async () => {
		for (const host of [
			'postgres.caderno-ns.svc.cluster.local',
			'postgres.caderno-ns.svc.cluster.local.',
			'POSTGRES.Caderno-NS.svc',
			'caderno-ns'
		]) {
			const url = `postgres://caderno@${host}:5432/caderno_e2e`;
			await expect(resetDatabase(url, '_e2e'), host).rejects.toThrow('production namespace');
			await expect(
				resetDatabase(url.replace('caderno_e2e', 'caderno_test'), '_test'),
				host
			).rejects.toThrow('production namespace');
		}
	});

	it('does not take the production namespace for a name that only contains it', () => {
		for (const host of ['caderno-ns2.example.com', 'my-caderno-ns.local', 'caderno-dev.svc']) {
			expect(
				() => refuseProductionHost(`postgres://caderno@${host}/caderno_e2e`),
				host
			).not.toThrow();
		}
	});

	it('gives no end-to-end URL for a server in the production namespace', () => {
		vi.stubEnv(
			'DATABASE_URL',
			'postgres://caderno@postgres.caderno-ns.svc.cluster.local/caderno_dev'
		);
		try {
			expect(() => e2eDatabaseUrl()).toThrow('production namespace');
		} finally {
			vi.unstubAllEnvs();
		}
	});
});
