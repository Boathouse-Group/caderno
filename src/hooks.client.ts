import type { HandleClientError } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import { PUBLIC_SENTRY_DSN } from '$app/env/public';
import { baseLocale, overwriteGetLocale, toLocale } from '#lib/paraglide/runtime.js';
import { analytics } from '#lib/posthog/index.ts';

/*
 * In the browser the language is the one the server rendered the page in (`<html lang>`): the
 * stored choice, else the browser's language, else English (hooks.server.ts). This replaces
 * Paraglide's own resolution in the browser, which writes the first language it resolves to the
 * cookie: only the language switch stores one (src/routes/locale/+server.ts).
 */
overwriteGetLocale(() => toLocale(document.documentElement.lang) ?? baseLocale);

/** PostHog, only with a key (decision 0097): it starts with the first page, before any click. */
void analytics();

/**
 * Sentry, only with a DSN: without one the browser never loads its code (decision 0087). Errors
 * caught before it has loaded are reported once it has.
 */
const dsn = PUBLIC_SENTRY_DSN;
const sentry = dsn
	? import('#lib/sentry/browser.ts').then(
			(module) => {
				module.startBrowserSentry(dsn, dev);
				return module;
			},
			() => undefined
		)
	: undefined;

/** Unset without a DSN, so SvelteKit's own handler runs. */
export const handleError: HandleClientError | undefined = sentry
	? async (input) => {
			const module = await sentry;
			if (module) await module.handleError(input);
			else if (input.kind === 'unknown') console.error(input.error);
		}
	: undefined;
