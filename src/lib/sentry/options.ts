import type { BrowserOptions, NodeOptions } from '@sentry/sveltekit';
import { scrubBreadcrumb, scrubEvent, scrubLog } from './scrub.ts';

/**
 * The Sentry options the server and the browser share: the SDK collects nothing about the person
 * or the request by itself, there is no tracing and no Session Replay, and every event,
 * breadcrumb and log is scrubbed on the way out (scrub.ts).
 */
export function privacyOptions(dsn: string, dev: boolean): BrowserOptions & NodeOptions {
	return {
		dsn,
		environment: dev ? 'development' : 'production',
		dataCollection: {
			userInfo: false,
			cookies: false,
			httpHeaders: false,
			httpBodies: [],
			urlQueryParams: false,
			graphQL: { document: false, variables: false },
			genAI: { inputs: false, outputs: false },
			mcp: { inputs: false, outputs: false },
			databaseQueryData: false,
			queues: false,
			stackFrameVariables: false
		},
		// No tracesSampleRate: no spans, so no span names or URLs to scrub.
		maxBreadcrumbs: 50,
		beforeSend: scrubEvent,
		beforeBreadcrumb: scrubBreadcrumb,
		beforeSendLog: scrubLog
	};
}
