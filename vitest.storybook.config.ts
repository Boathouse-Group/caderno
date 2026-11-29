import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig, mergeConfig } from 'vitest/config';
import appConfig from './vite.config.ts';

/**
 * Every story as a test in a headless Chromium (`pnpm test:storybook`): it renders without an
 * error, its `play` function passes, and axe finds no WCAG 2.1 A or AA violation. Kept apart from
 * `pnpm test`, on the app's Vite config without its test projects.
 */
export default mergeConfig(
	{ ...appConfig, test: undefined },
	defineConfig({
		plugins: [storybookTest({ configDir: '.storybook' })],
		test: {
			name: 'storybook',
			browser: {
				enabled: true,
				headless: true,
				provider: playwright(),
				instances: [{ browser: 'chromium' }]
			}
		}
	})
);
