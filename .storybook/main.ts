import { fileURLToPath } from 'node:url';
import { defineMain } from '@storybook/sveltekit/node';
import { mergeConfig, type Plugin } from 'vite';

/**
 * `$app/env/public` from `env-public.ts`, the same in dev, the static build and the tests. An
 * alias from a plugin that comes after SvelteKit's, so it wins over SvelteKit's own `$app` alias.
 */
const publicEnv = (): Plugin => ({
	name: 'caderno:storybook-env-public',
	config: () => ({
		resolve: {
			alias: {
				'$app/env/public': fileURLToPath(new URL('./env-public.ts', import.meta.url))
			}
		}
	})
});

/**
 * Storybook for the components in `src/lib/components` (wiki/operations/development.md). It
 * builds on the app's own `vite.config.ts`, so Tailwind, the theme and Paraglide are the app's.
 */
export default defineMain({
	// Titles follow the folders below `src/lib/components` (`ui/Badge`, `notes/NoteTree`).
	stories: [{ directory: '../src/lib/components', files: '**/*.stories.svelte', titlePrefix: '' }],
	addons: ['@storybook/addon-a11y', '@storybook/addon-vitest'],
	framework: '@storybook/sveltekit',
	core: { disableTelemetry: true },
	viteFinal: (viteConfig) =>
		mergeConfig(viteConfig, {
			plugins: [publicEnv()],
			// Optimised at start, so a cold run never reloads the page in the middle of the tests.
			// The editor and Mermaid load only when a story shows them.
			optimizeDeps: {
				include: [
					'@storybook/addon-a11y',
					'@storybook/addon-vitest',
					'@codemirror/commands',
					'@codemirror/lang-markdown',
					'@codemirror/language',
					'@codemirror/state',
					'@codemirror/view',
					'mermaid'
				]
			}
		})
});
