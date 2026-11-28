import * as Sentry from '@sentry/sveltekit';
import type { HandleClientError } from '@sveltejs/kit/hooks';
import { resolve } from '$app/paths';
import { privacyOptions } from './options.ts';

/**
 * Integrations the browser SDK adds by itself that this app leaves out: tracing, and a session
 * per page load (release health), which would send a request for every page.
 */
const LEFT_OUT = new Set(['BrowserTracing', 'BrowserSession']);

/**
 * Starts Sentry in the browser. Loaded by hooks.client.ts only when a DSN is configured. Reports
 * go to the app's own `/erros`, which forwards them to the DSN, so the page connects only to its
 * own origin and ad blockers leave them alone.
 */
export function startBrowserSentry(dsn: string, dev: boolean): void {
	Sentry.init({
		...privacyOptions(dsn, dev),
		tunnel: resolve('/erros'),
		sendClientReports: false,
		integrations: (defaults) => defaults.filter((integration) => !LEFT_OUT.has(integration.name))
	});
}

/** SvelteKit's client `handleError` with the report to Sentry. */
export const handleError = Sentry.handleErrorWithSentry<HandleClientError>();
