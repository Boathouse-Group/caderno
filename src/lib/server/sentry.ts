/**
 * Sentry on the server. hooks.server.ts imports this module only when PUBLIC_SENTRY_DSN is set,
 * so without a DSN the SDK is never loaded or started (decision 0087).
 */
import * as Sentry from '@sentry/sveltekit';
import type { HandleServerError } from '@sveltejs/kit/hooks';
import { dev } from '$app/env';
import { PUBLIC_SENTRY_DSN } from '$app/env/public';
import { serverSentryOptions } from './sentry-options.ts';

if (PUBLIC_SENTRY_DSN) Sentry.init(serverSentryOptions(PUBLIC_SENTRY_DSN, dev));

/** The request hook: request isolation and the release in each page for the browser. */
export const sentryHandle = Sentry.sentryHandle();

/** Our `handleError`, with unexpected errors and 5xx errors reported to Sentry. */
export function withSentry(handleError: HandleServerError): HandleServerError {
	return Sentry.handleErrorWithSentry(handleError);
}

/** Sends what is queued and stops the SDK, waiting at most two seconds. */
export async function closeSentry(): Promise<void> {
	await Sentry.close(2000);
}
