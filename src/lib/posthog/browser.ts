/**
 * PostHog in the browser, a chunk of its own that `analytics()` (index.ts) loads only when
 * PUBLIC_POSTHOG_KEY is set. It is the SDK's slim build without external loading, with only
 * autocapture and the session recorder, all in this chunk: the page runs no script
 * from PostHog's servers, and the parts left out (the toolbar, surveys, feature flags, error
 * tracking, logs) are not in the page at all.
 */
import posthog from 'posthog-js/dist/module.slim.no-external';
import { AnalyticsExtensions, SessionReplayExtensions } from 'posthog-js/dist/extension-bundles';
import 'posthog-js/dist/posthog-recorder';
import { postHogOptions } from './options.ts';

/** The opaque id the browser is identified as, or null while nobody is signed in. */
let identified: string | null = null;

/** Starts the SDK: page views, autocapture and the masked recording, all through the app. */
export function startPostHog(key: string): void {
	posthog.init(key, {
		...postHogOptions(window.location.origin),
		__extensionClasses: {
			autocapture: AnalyticsExtensions.autocapture,
			sessionRecording: SessionReplayExtensions.sessionRecording
		}
	});
}

/**
 * Follows who is signed in: identifies the browser by the opaque id from the server, and
 * starts a new anonymous id after signing out or when another account signs in.
 */
function identifyAs(id: string | null): void {
	if (id === identified) return;
	if (identified) posthog.reset();
	if (id) posthog.identify(id);
	identified = id;
}

/** One page view, after the identity is the one the page was loaded for. */
export function pageView(id: string | null): void {
	identifyAs(id);
	posthog.capture('$pageview');
}
