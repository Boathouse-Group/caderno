/**
 * The browser's renderer as Vite builds it (decision 0149), run under Node: the worker bundle,
 * built with the client's settings and the worker builds of its packages, renders the corpus
 * with the same HTML as the server, and its first chunk holds neither KaTeX nor Prism.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildBrowserRenderer } from '../../../../scripts/browser-renderer.ts';
import { renderNote } from '../render.ts';
import { contextOptions } from '../render-data.ts';
import { corpus, PROPERTY_NAMES } from './corpus.ts';
import type { WorkerReply } from './messages.ts';
import type { BrowserRenderInput } from './render-job.ts';

/** The first chunk's budget, gzipped: the renderer's core, without KaTeX and Prism. */
const FIRST_CHUNK_GZIP_BUDGET = 110 * 1024;

/** Runs a built module worker in a Node thread, with the globals a dedicated worker has. */
const SHIM = `
import { parentPort, workerData } from 'node:worker_threads';
const listeners = [];
globalThis.self = globalThis;
globalThis.postMessage = (message) => parentPort.postMessage(message);
globalThis.addEventListener = (type, listener) => {
	if (type === 'message') listeners.push(listener);
};
parentPort.on('message', (data) => {
	for (const listener of listeners) listener({ data });
});
await import(workerData.entry);
`;

let out = '';
let assets = '';
let worker: Worker;
let nextId = 0;

/** The built files of the worker: its entry, and every chunk by name. */
function files(): string[] {
	return readdirSync(assets).filter((name) => name.endsWith('.js'));
}

function read(name: string): string {
	return readFileSync(path.join(assets, name), 'utf8');
}

function renderBuilt(input: BrowserRenderInput): Promise<string> {
	const id = ++nextId;
	return new Promise((resolve, reject) => {
		const listen = (reply: WorkerReply) => {
			if (reply.id !== id) return;
			if (reply.type === 'rendered') resolve(reply.html);
			else if (reply.type === 'failed') reject(new Error(reply.error));
			else return;
			worker.off('message', listen);
		};
		worker.on('message', listen);
		worker.postMessage({ id, input });
	});
}

beforeAll(async () => {
	out = mkdtempSync(path.join(tmpdir(), 'browser-renderer-'));
	await buildBrowserRenderer(out);
	assets = path.join(out, 'assets');
	const entry = files().find((name) => name.startsWith('render.worker-'));
	if (!entry) throw new Error('the build has no render worker');
	writeFileSync(path.join(out, 'shim.mjs'), SHIM);
	worker = new Worker(path.join(out, 'shim.mjs'), {
		workerData: { entry: pathToFileURL(path.join(assets, entry)).href }
	});
}, 180_000);

afterAll(async () => {
	await worker?.terminate();
	if (out) rmSync(out, { recursive: true, force: true });
});

describe('the built browser renderer', () => {
	it('renders the corpus with the same HTML as the server, byte for byte', async () => {
		const notes = corpus();
		for (const note of notes) {
			const server = renderNote(note.content, { ...contextOptions(note.context), ...note.words });
			expect(await renderBuilt(note), note.name).toBe(server);
		}
		// The corpus reaches KaTeX and Prism.
		const all = notes.map((note) =>
			renderNote(note.content, { ...contextOptions(note.context), ...note.words })
		);
		expect(all.some((html) => html.includes('<math'))).toBe(true);
		expect(all.some((html) => html.includes('class="token keyword"'))).toBe(true);
	}, 120_000);

	it('renders an inner fence named like a built-in property as one with an unknown language', async () => {
		const base = corpus()[0];
		const render = (language: string) =>
			renderBuilt({
				...base,
				content: `\`\`\`\`markdown\n\`\`\`${language}\nx\n\`\`\`\n\`\`\`\`\n`
			});
		const unknown = await render('nolang');
		for (const name of PROPERTY_NAMES) {
			// Prism names the block's class after the first word of the name, in lower case.
			const word = /[a-z][\w-]*/i.exec(name)?.[0].toLowerCase() ?? '';
			const html = (await render(name)).replaceAll(name, 'nolang').replaceAll(word, 'nolang');
			expect(html, name).toBe(unknown);
		}
		expect(unknown).toContain('token code-block language-nolang');
	}, 60_000);

	it('loads KaTeX and each Prism language in chunks of their own, out of the first chunk', () => {
		const imports = (code: string, dynamic: boolean) =>
			[
				...code.matchAll(
					dynamic
						? /import\(\s*["']\.\/([^"']+)["']\s*\)/g
						: /(?:from|import)\s*["']\.\/([^"']+)["']/g
				)
			].map((match) => match[1]);
		const entry = files().find((name) => name.startsWith('render.worker-')) ?? '';
		const first = new Set([entry]);
		for (const name of first) for (const next of imports(read(name), false)) first.add(next);
		const firstCode = [...first].map(read).join('\n');
		const gzip = gzipSync(firstCode, { level: 9 }).length;

		const katex = files().filter((name) => read(name).includes('KaTeX parse error'));
		const language = (name: string) =>
			files().filter((file) =>
				new RegExp(`displayName\\s*=\\s*["'\`]${name}["'\`]`).test(read(file))
			);

		expect(gzip).toBeLessThan(FIRST_CHUNK_GZIP_BUDGET);
		expect(katex).toHaveLength(1);
		expect(first.has(katex[0])).toBe(false);
		for (const name of ['python', 'javascript', 'css', 'rust']) {
			const chunks = language(name);
			expect(chunks, name).toHaveLength(1);
			expect(first.has(chunks[0]), name).toBe(false);
			expect(chunks[0], name).not.toBe(katex[0]);
		}
		expect(firstCode).not.toContain('Unknown language');
	});
});
