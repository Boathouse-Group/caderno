import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gunzipSync, strFromU8, unzipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { uploadBuiltSourceMaps, uploadSourceMaps } from './sentry-upload';

/**
 * A stand-in for Sentry's chunk upload: it answers the CLI's calls, keeps the chunks it is sent
 * and puts them back together as the artifact bundle (a zip) that Sentry would assemble.
 */
function fakeSentry() {
	const received = new Map<string, Buffer>();
	let order: string[] = [];
	const requests: string[] = [];
	const server: Server = createServer((request, response) => {
		const body: Buffer[] = [];
		request.on('data', (part: Buffer) => body.push(part));
		request.on('end', () => {
			const data = Buffer.concat(body);
			requests.push(`${request.method} ${request.url}`);
			response.setHeader('content-type', 'application/json');
			if (request.url?.endsWith('/chunk-upload/') && request.method === 'GET') {
				const { port } = server.address() as { port: number };
				response.end(
					JSON.stringify({
						url: `http://127.0.0.1:${port}/api/0/organizations/org/chunk-upload/`,
						chunkSize: 8 * 1024 * 1024,
						chunksPerRequest: 64,
						maxFileSize: 1024 ** 3,
						maxRequestSize: 32 * 1024 * 1024,
						concurrency: 1,
						hashAlgorithm: 'sha1',
						compression: ['gzip'],
						accept: ['artifact_bundles', 'artifact_bundles_v2']
					})
				);
			} else if (request.url?.endsWith('/chunk-upload/') && request.method === 'POST') {
				const boundary = /boundary=(.+)$/.exec(String(request.headers['content-type']))?.[1];
				for (const part of data.toString('latin1').split(`--${boundary}`)) {
					const name = /filename="([^"]+)"/.exec(part)?.[1];
					if (!name) continue;
					const start = part.indexOf('\r\n\r\n') + 4;
					const end = part.lastIndexOf('\r\n');
					received.set(name, Buffer.from(part.slice(start, end), 'latin1'));
				}
				response.end('{}');
			} else if (request.url?.endsWith('/artifactbundle/assemble/')) {
				const { chunks } = JSON.parse(data.toString()) as { chunks: string[] };
				order = chunks;
				const missing = chunks.filter((chunk) => !received.has(chunk));
				response.end(
					JSON.stringify(
						missing.length ? { state: 'not_found', missingChunks: missing } : { state: 'ok' }
					)
				);
			} else {
				response.end('{}');
			}
		});
	});
	return {
		server,
		requests,
		/** The uploaded bundle: its release and its files by the URL they are served at. */
		bundle() {
			const zip = Buffer.concat(order.map((chunk) => gunzipSync(received.get(chunk)!)));
			const entries = unzipSync(new Uint8Array(zip));
			const manifest = JSON.parse(strFromU8(entries['manifest.json'])) as {
				release: string;
				files: Record<string, { url: string; headers: Record<string, string> }>;
			};
			return {
				release: manifest.release,
				files: new Map(
					Object.entries(manifest.files).map(([file, { url }]) => [url, Buffer.from(entries[file])])
				),
				sourcemapHeaders: new Map(
					Object.values(manifest.files).map(({ url, headers }) => [url, headers['Sourcemap']])
				)
			};
		}
	};
}

describe('uploading the source maps', () => {
	let directory: string;
	let sentry: ReturnType<typeof fakeSentry>;

	const script = 'var a=1;\nconsole.log(a);\n';
	const map =
		'{"version":3,"file":"a.js","sources":["../../../src/a.ts"],"sourcesContent":["const a = 1;\\nconsole.log(a);\\n"],"names":["a"],"mappings":"AAAA,IAAI,EAAE;AACN,QAAQ,GAAG,CAAC,CAAC"}\n';

	beforeEach(async () => {
		directory = mkdtempSync(path.join(tmpdir(), 'sentry-upload-'));
		mkdirSync(path.join(directory, 'immutable/chunks'), { recursive: true });
		writeFileSync(path.join(directory, 'immutable/chunks/a.js'), script);
		writeFileSync(path.join(directory, 'immutable/chunks/a.js.map'), map);
		sentry = fakeSentry();
		await new Promise<void>((resolve) => sentry.server.listen(0, '127.0.0.1', resolve));
	});

	afterEach(async () => {
		await new Promise((resolve) => sentry.server.close(resolve));
		rmSync(directory, { recursive: true, force: true });
		rmSync(`${directory}-staged`, { recursive: true, force: true });
	});

	async function upload() {
		const { port } = sentry.server.address() as { port: number };
		await uploadSourceMaps({
			directory,
			release: 'abc123',
			urlPrefix: '~/_app/',
			token: 'fake-token',
			org: 'org',
			project: 'project',
			url: `http://127.0.0.1:${port}`
		});
	}

	it(
		'sends the files as they are served, with no debug-ID snippet that shifts the map',
		{ timeout: 60_000 },
		async () => {
			await upload();
			const bundle = sentry.bundle();
			expect(bundle.release).toBe('abc123');
			expect(bundle.files.get('~/_app/immutable/chunks/a.js')?.toString()).toBe(script);
			expect(bundle.files.get('~/_app/immutable/chunks/a.js.map')?.toString()).toBe(map);
			expect(bundle.sourcemapHeaders.get('~/_app/immutable/chunks/a.js')).toBe('a.js.map');
			expect(readFileSync(path.join(directory, 'immutable/chunks/a.js'), 'utf8')).toBe(script);
			expect(sentry.requests).toContain('POST /api/0/organizations/org/releases/');
		}
	);

	describe('from the build output', () => {
		function options(staged: string, urlPrefix: string) {
			const { port } = sentry.server.address() as { port: number };
			return {
				directory: staged,
				release: 'abc123',
				urlPrefix,
				token: 'fake-token',
				org: 'org',
				project: 'project',
				url: `http://127.0.0.1:${port}`
			};
		}

		it('uploads a copy of the built directory, under the URL prefix of its name', async () => {
			const staged = `${directory}-staged`;
			await expect(uploadBuiltSourceMaps(directory, options(staged, '~/kit/'))).resolves.toBe(true);
			expect(sentry.bundle().files.get('~/kit/immutable/chunks/a.js')?.toString()).toBe(script);
			expect(readFileSync(path.join(staged, 'immutable/chunks/a.js'), 'utf8')).toBe(script);
		});

		it('does nothing, and does not fail, when the build wrote no such directory', async () => {
			const staged = `${directory}-staged`;
			mkdirSync(staged);
			writeFileSync(path.join(staged, 'old.js'), 'old');
			const missing = path.join(directory, 'no-such-dir');
			await expect(uploadBuiltSourceMaps(missing, options(staged, '~/_app/'))).resolves.toBe(false);
			expect(existsSync(staged)).toBe(false);
			expect(sentry.requests).toEqual([]);
		});

		it('refuses an upload without a release', async () => {
			await expect(
				uploadBuiltSourceMaps(directory, { ...options(`${directory}-staged`, '~/'), release: '' })
			).rejects.toThrow('release');
		});
	});
});
