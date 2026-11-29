import '@fontsource-variable/fraunces';
import '@fontsource-variable/dm-sans';
import '../src/routes/layout.css';
import addonA11y from '@storybook/addon-a11y';
import addonVitest from '@storybook/addon-vitest';
import { definePreview } from '@storybook/sveltekit';
import { baseLocale, overwriteGetLocale, toLocale } from '#lib/paraglide/runtime.js';

/*
 * As in hooks.client.ts, the language is the one on `<html lang>`. The decorator below sets it
 * from the toolbar's language, or from a story's `globals`.
 */
overwriteGetLocale(() => toLocale(document.documentElement.lang) ?? baseLocale);

export default definePreview({
	addons: [addonA11y(), addonVitest()],
	globalTypes: {
		locale: {
			description: 'The language of the messages',
			toolbar: {
				title: 'Language',
				icon: 'globe',
				items: [
					{ value: 'pt-pt', title: 'Português' },
					{ value: 'en', title: 'English' }
				],
				dynamicTitle: true
			}
		}
	},
	initialGlobals: { locale: 'pt-pt' },
	decorators: [
		(story, context) => {
			document.documentElement.lang = context.globals.locale === 'en' ? 'en' : 'pt-PT';
			return story();
		}
	],
	parameters: {
		layout: 'padded',
		// The rules every page of the app passes (tests/e2e/helpers/axe.ts); a violation fails the
		// story's test.
		a11y: {
			test: 'error',
			options: {
				runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
			}
		}
	}
});
