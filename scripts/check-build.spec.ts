import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parsePostHogKey } from '../src/env';
import { checkBuild } from './check-build';

const SNIPPET =
	'!function(){try{var e=globalThis;e._sentryDebugIds={};e._sentryDebugIdIdentifier="sentry-dbid-6a0f0377"}catch(e){}}();';
const SDK = 'var s="sentry.javascript.sveltekit",d=globalThis._sentryDebugIds;';

describe('the build output check', () => {
	let build: string;

	function write(file: string, content = '') {
		const target = path.join(build, file);
		mkdirSync(path.dirname(target), { recursive: true });
		writeFileSync(target, content);
	}

	beforeEach(() => {
		build = mkdtempSync(path.join(tmpdir(), 'check-build-'));
		write('client/_app/immutable/entry/app.js', 'console.log(1);');
		write('server/index.js', 'export {};');
		write('server/render-worker.js', 'export {};');
	});

	afterEach(() => rmSync(build, { recursive: true, force: true }));

	it('passes a build with no map and the SDK in its own chunk', () => {
		write('client/_app/immutable/chunks/sdk.js', SDK);
		expect(checkBuild(build)).toEqual([]);
	});

	it('finds a source map anywhere, compressed or not', () => {
		write('client/_app/immutable/chunks/a.js.map', '{}');
		write('server/chunks/b.js.map', '{}');
		write('client/_app/immutable/chunks/c.js.map.br', '');
		expect(checkBuild(build).sort()).toEqual([
			`client${path.sep}_app${path.sep}immutable${path.sep}chunks${path.sep}a.js.map: a source map is in the build output`,
			`client${path.sep}_app${path.sep}immutable${path.sep}chunks${path.sep}c.js.map.br: a source map is in the build output`,
			`server${path.sep}chunks${path.sep}b.js.map: a source map is in the build output`
		]);
	});

	it('finds the debug-ID snippet in an app chunk and in the SDK chunk', () => {
		write('client/_app/immutable/chunks/a.js', `${SNIPPET}console.log(2);`);
		write('client/_app/immutable/chunks/sdk.js', SNIPPET + SDK);
		expect(checkBuild(build)).toHaveLength(2);
	});

	it('finds every key parsePostHogKey accepts, `_` and `-` included', () => {
		for (const key of ['phc_a-b_c', 'phc_x', `phc_${'-_'.repeat(100)}`]) {
			expect(() => parsePostHogKey(key)).not.toThrow();
			write('client/_app/immutable/chunks/key.js', `init("${key}")`);
			expect(checkBuild(build), key).toHaveLength(1);
		}
	});

	it('finds a PostHog project key in a client or a server file', () => {
		const key = `phc_${'a1B2'.repeat(10)}`;
		write('client/_app/immutable/chunks/a.js', `init("${key}")`);
		write('server/chunks/env.js', `const k = '${key}';`);
		// The key's validation pattern is code, not a key.
		write('server/chunks/check.js', 'const re = /^phc_[A-Za-z0-9_-]{1,200}$/;');
		expect(checkBuild(build).sort()).toEqual([
			`client${path.sep}_app${path.sep}immutable${path.sep}chunks${path.sep}a.js: it holds a PostHog project key`,
			`server${path.sep}chunks${path.sep}env.js: it holds a PostHog project key`
		]);
	});

	it('finds the render worker missing, or started from its source file', () => {
		rmSync(path.join(build, 'server/render-worker.js'));
		write('server/chunks/pool.js', 'new Worker(new URL("./render-worker.ts", import.meta.url));');
		expect(checkBuild(build).sort()).toEqual([
			`server${path.sep}chunks${path.sep}pool.js: it starts the render worker from its source file`,
			`server${path.sep}render-worker.js: the render worker is missing from the build output`
		]);
	});

	it('finds debug IDs read in a chunk that is not the SDK', () => {
		write('client/_app/immutable/chunks/a.js', 'var d=globalThis._sentryDebugIds;');
		expect(checkBuild(build)).toEqual([
			`client${path.sep}_app${path.sep}immutable${path.sep}chunks${path.sep}a.js: it reads or sets debug IDs and is not the browser SDK's chunk`
		]);
	});
});
