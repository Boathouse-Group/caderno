import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const IMAGE = 'ghcr.io/boathouse-group/caderno';

function read(file: string): string {
	return readFileSync(file, 'utf8');
}

function readYaml<T>(file: string): T {
	return parse(read(file)) as T;
}

/** The Compose file, `.env.example` and the Helm chart name the same release of the image. */
describe('the release the installs run', () => {
	const compose = readYaml<{ services: { app: { image?: string; build?: unknown } } }>(
		'compose.yaml'
	);
	const chart = readYaml<{ appVersion: string }>('deploy/helm/notebook/Chart.yaml');
	const values = readYaml<{ image: { repository: string; tag: string } }>(
		'deploy/helm/notebook/values.yaml'
	);
	const version = String(chart.appVersion);

	it('is a release number', () => {
		expect(version).toMatch(/^\d+\.\d+\.\d+$/);
	});

	it('is the published image in compose.yaml, which does not build it', () => {
		expect(compose.services.app.image).toBe(`${IMAGE}:\${CADERNO_VERSION:-${version}}`);
		expect(compose.services.app.build).toBeUndefined();
	});

	it('is the value .env.example shows', () => {
		expect(read('.env.example')).toContain(`# CADERNO_VERSION="${version}"`);
	});

	it('is the image the chart runs by default', () => {
		expect(values.image.repository).toBe(IMAGE);
		expect(values.image.tag).toBe('');
	});
});
