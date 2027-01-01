import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { sentrySvelteKit } from '@sentry/sveltekit/vite';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadEnv, type Plugin } from 'vite';
import { uploadBuiltSourceMaps } from './scripts/sentry-upload.ts';
import {
	browserRendererWorker,
	refractorLanguagesModule,
	serverRenderCommand,
	workerBuildAliases
} from './scripts/browser-renderer.ts';

/**
 * `vite dev` over HTTPS on every interface, for a review from another machine at an https
 * ORIGIN (wiki/operations/development.md). Only when DEV_HTTPS_CERT and DEV_HTTPS_KEY name
 * the files and ORIGIN is https; tests, builds and preview never use it.
 */
function devHttps(): Plugin {
	return {
		name: 'dev-https',
		config(_, { command, mode, isPreview }) {
			if (command !== 'serve' || isPreview || mode !== 'development') return;
			const env = loadEnv(mode, process.cwd(), '');
			if (!env.DEV_HTTPS_CERT || !env.DEV_HTTPS_KEY || !env.ORIGIN?.startsWith('https:')) return;
			return {
				server: {
					https: { cert: readFileSync(env.DEV_HTTPS_CERT), key: readFileSync(env.DEV_HTTPS_KEY) },
					host: '0.0.0.0',
					allowedHosts: [new URL(env.ORIGIN).hostname]
				}
			};
		}
	};
}

/** The render worker's source, and its file at the root of the server output. */
const RENDER_WORKER_SOURCE = 'src/lib/server/render/render-worker.ts';
const RENDER_WORKER_OUTPUT = 'render-worker.js';

/**
 * The render worker ([decision 0135](wiki/decisions/0135-notes-render-in-a-worker-with-a-time-limit.md))
 * as one more entry of the server build, the way adapter-node adds its own: `render-worker.js`
 * at the root of the server output, which the adapter copies to `build/server/`. The pool names
 * the worker by its source file (`./render-worker.ts`, which Node runs as it is in development
 * and tests); each server chunk that holds that name gets the built file's path from itself.
 */
function renderWorker(): Plugin {
	return {
		name: 'render-worker',
		apply: 'build',
		config: () => ({
			environments: {
				ssr: {
					build: {
						rolldownOptions: {
							input: { 'render-worker': path.resolve(RENDER_WORKER_SOURCE) }
						}
					}
				}
			}
		}),
		applyToEnvironment: (environment) => environment.name === 'ssr',
		renderChunk(code, chunk) {
			const source = `./${path.basename(RENDER_WORKER_SOURCE)}`;
			if (!code.includes(source)) return null;
			const built = path.posix.relative(path.posix.dirname(chunk.fileName), RENDER_WORKER_OUTPUT);
			return code.replaceAll(source, built.startsWith('.') ? built : `./${built}`);
		}
	};
}

/**
 * Only CI's image build has the token. Then the client's source maps are emitted (hidden: no
 * `sourceMappingURL` comment), uploaded for the release by `uploadClientMaps` and deleted by the
 * Dockerfile. Other builds emit none, and no build emits the server's: it is not minified and
 * nothing reads its maps.
 */
const emitSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN);

/** The directory of the built client files in the URL (SvelteKit's `appDir`). */
const APP_DIR = '_app';

/**
 * The browser render worker's chunks keep their module's name (`math-[hash].js` for KaTeX), in
 * SvelteKit's immutable worker directory, so a test can tell which part a request loads.
 * SvelteKit sets the worker's file names in a `pre` config hook, which overrides the top-level
 * `worker` option; this hook runs after it.
 */
function workerChunkNames(): Plugin {
	return {
		name: 'worker-chunk-names',
		apply: 'build',
		config: () => ({
			worker: {
				rolldownOptions: {
					output: { chunkFileNames: `${APP_DIR}/immutable/workers/chunks/[name]-[hash].js` }
				}
			}
		})
	};
}

/** Where the client's built files and maps are copied for the upload. */
const STAGED_MAPS = '.svelte-kit/sentry-source-maps';

/**
 * When the browser build ends, copies the client's `APP_DIR` (chunks and maps) aside and uploads
 * the copy for the release, by URL prefix, as it is: the files in `build/client` are served to
 * every install, so they stay free of Sentry code (no debug IDs), and the upload adds none to
 * the copy either, which would shift the map by a line and no longer match the served file.
 */
function uploadClientMaps(): Plugin {
	return {
		name: 'upload-client-source-maps',
		apply: 'build',
		applyToEnvironment: (environment) => environment.name === 'client',
		async closeBundle(error?: Error) {
			// A failed build shows its own error.
			if (error) return;
			await uploadBuiltSourceMaps(path.join(this.environment.config.build.outDir, APP_DIR), {
				directory: STAGED_MAPS,
				// CI passes the commit of the image (SENTRY_RELEASE, as the Dockerfile says).
				release: process.env.SENTRY_RELEASE ?? '',
				urlPrefix: `~/${APP_DIR}/`,
				token: process.env.SENTRY_AUTH_TOKEN ?? '',
				org: process.env.SENTRY_ORG,
				project: process.env.SENTRY_PROJECT,
				url: process.env.SENTRY_URL
			});
		}
	};
}

/**
 * Keeps the app out of the component tests. A component that calls one of our endpoints reaches
 * Vitest's own dev server, where SvelteKit would start the whole app, with its email scheduler
 * and the background job that follows each tick, on the database the server tests use. Here, before
 * SvelteKit's handler, every request gets 503 but one for a file, found as that handler finds it.
 */
function noAppInComponentTests(): Plugin {
	return {
		name: 'no-app-in-component-tests',
		enforce: 'pre',
		configureServer: (server) => () => {
			server.middlewares.use((req, res, next) => {
				const { pathname } = new URL(req.url ?? '/', 'http://localhost');
				const file = path.join(server.config.root, decodeURI(pathname));
				if (statSync(file, { throwIfNoEntry: false })?.isFile()) return next();
				res.writeHead(503).end('The app does not run in the component tests.');
			});
		}
	};
}

export default defineConfig({
	// The flags that strip tracing and Session Replay code from the SDK (decision 0087, point 5),
	// set here and not by the Sentry plugin's `bundleSizeOptimizations`: given only those, the
	// plugin stays in every build, dev server and test run and reports its own usage to Sentry,
	// whatever `telemetry` says. Without them and the token there is no Sentry plugin at all.
	define: {
		__SENTRY_TRACING__: false,
		__RRWEB_EXCLUDE_IFRAME__: true,
		__RRWEB_EXCLUDE_SHADOW_DOM__: true,
		__SENTRY_EXCLUDE_REPLAY_WORKER__: true
	},
	build: { sourcemap: emitSourceMaps ? 'hidden' : undefined },
	// SvelteKit would otherwise emit the server's maps too, and nothing reads them.
	environments: { ssr: { build: { sourcemap: false } } },
	// The browser's render worker (decision 0149): ES modules, with Prism's languages as a
	// module made at build time, and the worker builds of two packages that need the DOM.
	worker: browserRendererWorker(),
	resolve: { alias: workerBuildAliases() },
	plugins: [
		devHttps(),
		renderWorker(),
		workerChunkNames(),
		refractorLanguagesModule(),
		...(emitSourceMaps ? [uploadClientMaps()] : []),
		tailwindcss(),
		// Gives each build its release (SENTRY_RELEASE, else the git commit). With
		// SENTRY_AUTH_TOKEN (CI's image build) it also creates and finalizes the release; the maps
		// go up from `uploadClientMaps`, by release and URL prefix and never by debug ID: the
		// debug-ID snippet is Sentry code in every chunk, and the one public image serves every
		// install, which must load no Sentry code without a DSN. It adds no instrumentation:
		// without a DSN at run time nothing reports.
		sentrySvelteKit({
			autoUploadSourceMaps: emitSourceMaps,
			sourcemaps: { injectDebugIds: false },
			release: { setCommits: false },
			autoInstrument: false,
			buildTimeInstrumentation: false,
			telemetry: false
		}),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
			appDir: APP_DIR,
			// A tab left open across a deploy learns of the new release within 5 minutes, so its next
			// navigation is a full page load: the old components never meet a new page data shape.
			version: { pollInterval: 5 * 60_000 },
			// The built-in check also refuses OAuth token requests, which servers send without an
			// Origin header. hooks.server.ts applies the same check with that exception.
			csrf: { trustedOrigins: ['*'] },
			// Scripts only from this origin, plus SvelteKit's own inline scripts by nonce (hash on
			// prerendered pages). Styles allow 'unsafe-inline': Mermaid writes <style> elements and
			// style attributes into its diagrams, CodeMirror, Vite and ui-sdk add <style> elements, and
			// Svelte's style: directives and ui-sdk's parts render style attributes; none of them can
			// run code. ui-sdk needs no csp-nonce meta tag while 'unsafe-inline' stays.
			// Images only from here or data: URLs, so a note cannot load a tracking pixel. No
			// form-action: the consent and sign-in forms redirect to assistants and providers.
			// The settings pages that check a new public address widen connect-src (hooks.server.ts).
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['self'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:'],
					'font-src': ['self'],
					'connect-src': ['self'],
					'object-src': ['none'],
					'base-uri': ['self'],
					'frame-ancestors': ['none']
				}
			}
		}),

		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			emitTsDeclarations: true,
			// No locale in the URL: OAuth, MCP and email links must stay stable. The choice in the
			// switch (cookie), else the browser's language if it is one of ours, else English. The
			// server decides it and matches any region of our languages (`withOurLocales`); the
			// browser keeps the language the server rendered (hooks.client.ts).
			strategy: ['cookie', 'preferredLanguage', 'baseLocale']
		})
	],
	// Packages that ship .svelte files or import $app/* must go through Vite in SSR,
	// otherwise Node loads them raw and fails.
	ssr: { noExternal: ['@lucide/svelte', 'sveltekit-superforms', '@ui-sdk/svelte'] },
	// Each ui-sdk entry the app imports, so the dev server optimises them at start and never
	// reloads the page halfway through a session when a route first imports one. Add new ones here.
	// The PostHog SDK too: the browser loads it only with PUBLIC_POSTHOG_KEY. And CodeMirror, which
	// the note editor imports only when it opens. And the parts the browser's render worker loads
	// when a note needs them (decision 0149), and the YAML reader of a version's title (decision 0151).
	optimizeDeps: {
		include: [
			'refractor/core',
			'rehype-katex',
			'yaml',
			'@codemirror/commands',
			'@codemirror/lang-markdown',
			'@codemirror/language',
			'@codemirror/state',
			'@codemirror/view',
			'posthog-js/dist/module.slim.no-external',
			'posthog-js/dist/extension-bundles',
			'posthog-js/dist/posthog-recorder',
			'@ui-sdk/core',
			'@ui-sdk/svelte/alert-dialog',
			'@ui-sdk/svelte/button',
			'@ui-sdk/svelte/dialog',
			'@ui-sdk/svelte/field',
			'@ui-sdk/svelte/input',
			'@ui-sdk/svelte/menu',
			'@ui-sdk/svelte/popover',
			'@ui-sdk/svelte/select',
			'@ui-sdk/svelte/textarea',
			'@ui-sdk/svelte/tooltip'
		]
	},
	// A second dev server (the end-to-end tests' app for sign-in providers) keeps its own cache.
	...(process.env.VITE_CACHE_DIR ? { cacheDir: process.env.VITE_CACHE_DIR } : {}),
	server: { port: 5190, strictPort: true, host: '127.0.0.1' },
	preview: { port: 4190, strictPort: true },
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				plugins: [noAppInComponentTests()],
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }],
						commands: { serverRender: serverRenderCommand }
					},
					// `*.browser.spec.ts`: tests of browser code that is not a component.
					include: ['src/**/*.svelte.{test,spec}.{js,ts}', 'src/**/*.browser.{test,spec}.ts'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: [
						'src/**/*.{test,spec}.{js,ts}',
						'scripts/**/*.{test,spec}.{js,ts}',
						'tests/e2e/helpers/**/*.spec.ts'
					],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', 'src/**/*.browser.{test,spec}.ts'],
					globalSetup: ['./tests/setup/database.ts'],
					setupFiles: ['./tests/setup/mail.ts', './tests/setup/stripe.ts'],
					fileParallelism: false
				}
			}
		]
	}
});
