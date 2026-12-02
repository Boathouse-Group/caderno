/**
 * The build of the browser's renderer (decision 0149): the page starts it as a module worker
 * (`src/lib/markdown/browser/render-in-browser.ts`), which Vite builds as ES modules so that
 * KaTeX and each Prism language load in chunks of their own.
 */
import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import type { Alias, Plugin, UserConfig } from 'vite';
import type { RefractorLanguages } from './refractor-languages.ts';

const VIRTUAL = 'virtual:refractor-languages';
const RESOLVED = `\0${VIRTUAL}`;
const TABLE_SCRIPT = fileURLToPath(new URL('./refractor-languages.ts', import.meta.url));

/** The table of `refractor-languages.ts`, made in a process of its own. */
export async function refractorLanguagesTable(): Promise<RefractorLanguages> {
	const { stdout } = await promisify(execFile)(process.execPath, [TABLE_SCRIPT], {
		maxBuffer: 16 * 1024 * 1024
	});
	return JSON.parse(stdout) as RefractorLanguages;
}

/**
 * `virtual:refractor-languages`: Prism's languages in the order of `refractor/all`, their
 * aliases, the closure each one loads with, and a loader per language, which the build makes a
 * chunk of its own.
 */
export function refractorLanguagesModule(): Plugin {
	let code: Promise<string> | undefined;
	return {
		name: 'refractor-languages',
		resolveId: (id) => (id === VIRTUAL ? RESOLVED : null),
		load(id) {
			if (id !== RESOLVED) return null;
			code ??= refractorLanguagesTable().then(({ order, aliases, closures }) => {
				const require = createRequire(import.meta.url);
				const loaders = order.map((name) => {
					const file = require.resolve(`refractor/${name}`).split(path.sep).join('/');
					return `\t${JSON.stringify(name)}: () => import(${JSON.stringify(file)})`;
				});
				return [
					`export const ORDER = ${JSON.stringify(order)};`,
					`export const ALIASES = ${JSON.stringify(aliases)};`,
					`export const CLOSURES = ${JSON.stringify(closures)};`,
					`export const LOADERS = {\n${loaders.join(',\n')}\n};`
				].join('\n');
			});
			return code;
		}
	};
}

/**
 * The file a package's `worker` export names. `chain` is the package and the packages that
 * import it, outermost first, each resolved from the one before.
 */
function workerExport(chain: string[]): string {
	let file = fileURLToPath(import.meta.url);
	for (const name of chain) file = createRequire(file).resolve(name);
	let dir = path.dirname(file);
	while (!existsSync(path.join(dir, 'package.json'))) dir = path.dirname(dir);
	const manifest = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
		exports: Record<string, string | Record<string, string>>;
	};
	const entry = manifest.exports['.'] ?? manifest.exports;
	const target = typeof entry === 'string' ? entry : entry.worker;
	if (!target) throw new Error(`${chain.at(-1)} has no worker export`);
	return path.join(dir, target);
}

/**
 * Two packages of the renderer have a browser build that needs `document` or `DOMParser`, which
 * a worker lacks: they resolve to their `worker` build everywhere in the client, which is also
 * the build Node uses on the server, so the browser decodes entities and reads KaTeX's HTML as
 * the server does. Nothing else in the client imports them.
 */
export function workerBuildAliases(): Alias[] {
	return [
		['remark-parse', 'mdast-util-from-markdown', 'decode-named-character-reference'],
		['rehype-katex', 'hast-util-from-html-isomorphic']
	].map((chain) => ({
		find: new RegExp(`^${chain.at(-1)}$`),
		replacement: workerExport(chain)
	}));
}

/** The workers' build: ES modules, so a worker can load chunks on demand. */
export function browserRendererWorker(): NonNullable<UserConfig['worker']> {
	return { format: 'es', plugins: () => [refractorLanguagesModule()] };
}

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * The server's HTML for a note of the test corpus (`src/lib/markdown/browser/corpus.ts`): a
 * command of the browser tests, which compare it with the browser's render. Node loads the
 * modules as they are, as the render worker does.
 */
export async function serverRenderCommand(_context: unknown, name: string): Promise<string> {
	const load = (file: string) => import(pathToFileURL(path.join(ROOT, file)).href);
	const [{ corpus }, { renderNote }, { contextOptions }] = (await Promise.all([
		load('src/lib/markdown/browser/corpus.ts'),
		load('src/lib/markdown/render.ts'),
		load('src/lib/markdown/render-data.ts')
	])) as [
		typeof import('../src/lib/markdown/browser/corpus.ts'),
		typeof import('../src/lib/markdown/render.ts'),
		typeof import('../src/lib/markdown/render-data.ts')
	];
	const note = corpus().find((candidate) => candidate.name === name);
	if (!note) throw new Error(`The corpus has no note named ${name}`);
	return renderNote(note.content, { ...contextOptions(note.context), ...note.words });
}

/**
 * Builds the page's side of the renderer into `outDir`, with the worker settings of
 * `vite.config.ts`: Vite builds the worker as the app's build does, into `outDir/assets`.
 */
export async function buildBrowserRenderer(outDir: string): Promise<void> {
	const { build } = await import('vite');
	await build({
		configFile: false,
		root: ROOT,
		logLevel: 'warn',
		mode: 'production',
		resolve: { alias: workerBuildAliases() },
		plugins: [refractorLanguagesModule()],
		worker: browserRendererWorker(),
		build: {
			outDir,
			emptyOutDir: true,
			copyPublicDir: false,
			modulePreload: false,
			rolldownOptions: {
				input: path.join(ROOT, 'src/lib/markdown/browser/render-in-browser.ts'),
				preserveEntrySignatures: 'exports-only'
			}
		}
	});
}
