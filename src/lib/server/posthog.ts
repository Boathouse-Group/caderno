/**
 * PostHog on the server (decision 0097): the opaque id a signed-in browser is identified by, and
 * the one server event, a sign-up refused because sign-ups are closed. Without
 * PUBLIC_POSTHOG_KEY the SDK is never loaded and nothing is sent.
 */
import { createHmac, hkdfSync, randomUUID } from 'node:crypto';
import type { PostHog } from 'posthog-node';
import { BETTER_AUTH_SECRET } from '$app/env/private';
import { getRequestEvent } from '$app/server';
import { PUBLIC_POSTHOG_HOST, PUBLIC_POSTHOG_KEY } from '$app/env/public';
import { logger } from '#lib/server/logger.ts';

/** Whether PostHog is on: its key is set. */
export const postHogEnabled = Boolean(PUBLIC_POSTHOG_KEY);

let idKey: Buffer | undefined;

/**
 * The id PostHog knows a signed-in person by: an HMAC of the account id, keyed by a key
 * derived from BETTER_AUTH_SECRET. Stable for the account, never its email or name, and not
 * the account id itself, so nothing in PostHog matches an id seen elsewhere (an admin link, a
 * log line) without this server.
 */
export function analyticsId(userId: string): string {
	idKey ??= Buffer.from(hkdfSync('sha256', BETTER_AUTH_SECRET, '', 'analytics-id', 32));
	return createHmac('sha256', idKey).update(userId).digest('base64url');
}

let client: Promise<PostHog | undefined> | undefined;

/** The server SDK, created on first use: events in a queue, sent in batches. */
function postHog(): Promise<PostHog | undefined> | undefined {
	const key = PUBLIC_POSTHOG_KEY;
	if (!key) return undefined;
	client ??= import('posthog-node').then(
		({ PostHog }) =>
			new PostHog(key, {
				host: PUBLIC_POSTHOG_HOST,
				flushAt: 20,
				flushInterval: 10_000,
				disableGeoip: true,
				enableExceptionAutocapture: false,
				captureTracingHeaders: false
			}),
		(err: unknown) => {
			logger.warn({ err }, 'PostHog could not start');
			return undefined;
		}
	);
	return client;
}

/** Where a refused sign-up came from: the way in, the page, and the page's language. */
export interface RefusedSignUp {
	source: 'email' | 'provider';
	/** The route id of the page the sign-up started on. */
	page: string;
	locale: string;
}

/** The path of the request being answered, or null outside a request (a script, the start). */
export function requestPath(): string | null {
	try {
		return getRequestEvent().url.pathname;
	} catch {
		return null;
	}
}

/**
 * Counts one sign-up refused because sign-ups are closed: no email, no address, no person
 * profile, and a new random id each time, so two attempts are never linked.
 */
export function recordRefusedSignUp(attempt: RefusedSignUp): void {
	void postHog()?.then((posthog) =>
		posthog?.capture({
			distinctId: randomUUID(),
			event: 'signup_refused_closed',
			properties: {
				$process_person_profile: false,
				source: attempt.source,
				page: attempt.page,
				locale: attempt.locale
			}
		})
	);
}

/** Sends what is queued and stops the SDK, waiting at most two seconds. */
export async function closePostHog(): Promise<void> {
	const posthog = await client;
	await posthog?.shutdown(2000);
}
