import { paraglideVitePlugin } from '@inlang/paraglide-js';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { sentrySvelteKit } from '@sentry/sveltekit/vite';
import { cpSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { loadEnv, type Plugin } from 'vite';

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

/**
 * Only CI's image build has the token. Then the client's source maps are emitted (hidden: no
 * `sourceMappingURL` comment), uploaded for the release by `sentrySvelteKit` and deleted by the
 * Dockerfile. Other builds emit none.
 */
const uploadSourceMaps = Boolean(process.env.SENTRY_AUTH_TOKEN);

/** Where the client's built files and maps are copied for the upload. */
const STAGED_MAPS = '.svelte-kit/sentry-source-maps';

/**
 * Copies the client's `_app` (chunks and maps) aside when the browser build ends. Sentry's CLI
 * injects debug IDs into the files it uploads, and the files in `build/client` are served to
 * every install: it uploads this copy instead, by release and URL prefix, so those files stay free
 * of Sentry code.
 */
function stageClientMaps(): Plugin {
	return {
		name: 'stage-client-source-maps',
		apply: 'build',
		applyToEnvironment: (environment) => environment.name === 'client',
		closeBundle() {
			rmSync(STAGED_MAPS, { recursive: true, force: true });
			cpSync(path.join(this.environment.config.build.outDir, '_app'), STAGED_MAPS, {
				recursive: true
			});
		}
	};
}

export default defineConfig({
	build: { sourcemap: uploadSourceMaps ? 'hidden' : undefined },
	plugins: [
		devHttps(),
		...(uploadSourceMaps ? [stageClientMaps()] : []),
		tailwindcss(),
		// Gives each build its release (SENTRY_RELEASE, else the git commit) and, only when
		// SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT are set (CI's image build), uploads the
		// client source maps for it (the Dockerfile then deletes them, so no map is ever served).
		// It adds no instrumentation and sends no telemetry: without a DSN at run time nothing reports.
		// The maps go up by release and URL prefix (`uploadLegacySourcemaps`), never by debug ID:
		// the debug-ID snippet is Sentry code in every chunk, and the one public image serves
		// every install, which must load no Sentry code without a DSN.
		sentrySvelteKit({
			autoUploadSourceMaps: uploadSourceMaps,
			sourcemaps: { injectDebugIds: false },
			// `uploadLegacySourcemaps` is the bundler plugin's option; SvelteKit's types leave it out.
			release: {
				setCommits: false,
				uploadLegacySourcemaps: [{ paths: [STAGED_MAPS], urlPrefix: '~/_app/' }]
			} as NonNullable<Parameters<typeof sentrySvelteKit>[0]>['release'],
			autoInstrument: false,
			buildTimeInstrumentation: false,
			telemetry: false,
			bundleSizeOptimizations: {
				excludeTracing: true,
				excludeReplayIframe: true,
				excludeReplayShadowDom: true,
				excludeReplayWorker: true
			}
		}),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter(),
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
	optimizeDeps: {
		include: [
			'@ui-sdk/core',
			'@ui-sdk/svelte/alert-dialog',
			'@ui-sdk/svelte/button',
			'@ui-sdk/svelte/dialog',
			'@ui-sdk/svelte/field',
			'@ui-sdk/svelte/input',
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
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}', 'scripts/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					globalSetup: ['./tests/setup/database.ts'],
					setupFiles: ['./tests/setup/mail.ts'],
					fileParallelism: false
				}
			}
		]
	}
});
