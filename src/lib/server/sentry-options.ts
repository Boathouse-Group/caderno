import * as Sentry from '@sentry/sveltekit';
import { privacyOptions } from '#lib/sentry/options.ts';

/** Server log lines sent to Sentry Logs: warnings and errors, not the routine info lines. */
export const SENTRY_LOG_LEVELS = ['warn', 'error', 'fatal'] as const;

/**
 * Server log lines that also become Sentry issues: an error line with an `err` reports that
 * error (background work such as the MCP tools and the email scheduler logs its failures and
 * does not throw), one without reports its message. The raw error goes through `beforeSend`
 * like any other, so a failed query's parameters never leave.
 */
export const SENTRY_ISSUE_LEVELS = ['error', 'fatal'] as const;

/** The server SDK's options: the shared privacy options, pino, and Node's rejection policy. */
export function serverSentryOptions(dsn: string, dev: boolean): Sentry.NodeOptions {
	return {
		...privacyOptions(dsn, dev),
		integrations: [
			Sentry.pinoIntegration({
				log: { levels: [...SENTRY_LOG_LEVELS] },
				error: { levels: [...SENTRY_ISSUE_LEVELS] }
			}),
			// The SDK's default only warns. Strict reports the rejection and exits, as Node does
			// when nothing listens for `unhandledRejection`.
			Sentry.onUnhandledRejectionIntegration({ mode: 'strict' })
		]
	};
}
