import * as Sentry from '@sentry/sveltekit';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loggerOptions } from './logger.ts';
import { SENTRY_ISSUE_LEVELS, SENTRY_LOG_LEVELS, serverSentryOptions } from './sentry-options.ts';

const DSN = 'https://0123456789abcdef0123456789abcdef@o1.ingest.de.sentry.io/42';
const NOTE_PATH = 'Projects/Plano secreto.md';
const TITLE = 'Plano secreto';
const EMAIL = 'ana.silva@example.com';
const IPV4 = '203.0.113.77';

type Item = [{ type: string }, Record<string, unknown>];

/** What the SDK handed to its transport, as items of envelopes. */
const items: Item[] = [];

const events = (): Array<Record<string, unknown>> =>
	items.filter(([header]) => header.type === 'event').map(([, payload]) => payload);

function drizzleError(): DrizzleQueryError {
	return new DrizzleQueryError(
		'insert into "note" ("path", "title", "owner_email", "ip") values ($1, $2, $3, $4)',
		[NOTE_PATH, TITLE, EMAIL, IPV4],
		new Error('duplicate key')
	);
}

/** The loggers of the app, written to nowhere. */
const log = pino(loggerOptions, { write: () => undefined });

beforeAll(() => {
	Sentry.init({
		...serverSentryOptions(DSN, true),
		transport: () => ({
			send: (envelope: unknown) => {
				items.push(...(envelope as [unknown, Item[]])[1]);
				return Promise.resolve({});
			},
			flush: () => Promise.resolve(true)
		})
	});
});

afterAll(async () => {
	await Sentry.close(100);
});

describe('the server options', () => {
	it('send warnings and errors as logs and errors and fatals as issues', () => {
		expect(SENTRY_LOG_LEVELS).toEqual(['warn', 'error', 'fatal']);
		expect(SENTRY_ISSUE_LEVELS).toEqual(['error', 'fatal']);
		const names = serverSentryOptions(DSN, false).integrations as Array<{ name: string }>;
		expect(names.map((integration) => integration.name)).toEqual(['Pino', 'OnUnhandledRejection']);
	});
});

describe('errors logged by background work', () => {
	it('become issues, scrubbed like any other event', async () => {
		items.length = 0;
		log.error({ err: drizzleError(), step: 'tick', path: NOTE_PATH }, 'email tick failed');
		await Sentry.flush(1000);
		const reported = events();
		expect(reported).toHaveLength(1);
		const json = JSON.stringify(reported[0]);
		for (const secret of [NOTE_PATH, TITLE, EMAIL, IPV4]) {
			expect(json, secret).not.toContain(secret);
		}
		const values = (reported[0].exception as { values: Array<{ value: string }> }).values.map(
			(exception) => exception.value
		);
		expect(values.some((value) => value.startsWith('Failed query: insert into'))).toBe(true);
		expect(values.join('')).not.toContain('params');
		expect(reported[0].level).toBe('error');
	});

	it('are not reported again as logs with their values', async () => {
		items.length = 0;
		log.error({ err: drizzleError() }, 'mcp tool failed');
		log.warn({ err: drizzleError() }, 'only a warning');
		await Sentry.flush(1000);
		expect(JSON.stringify(items)).not.toContain(NOTE_PATH);
		expect(JSON.stringify(items)).not.toContain(EMAIL);
		expect(events()).toHaveLength(1);
	});

	it('make one issue, not two, for an error that handleError reports and logs', async () => {
		items.length = 0;
		const handleError = Sentry.handleErrorWithSentry(({ error }) => {
			log.error({ err: error }, 'unhandled error');
		});
		const error = drizzleError();
		void handleError({
			error,
			event: { route: { id: '/notes' }, url: new URL('https://x.example/notes') },
			status: 500,
			message: 'Internal Error'
		} as unknown as Parameters<typeof handleError>[0]);
		await Sentry.flush(1000);
		expect(events()).toHaveLength(1);
	});

	it('also report an error line that has no err, and no info line', async () => {
		items.length = 0;
		log.info({ err: new Error('routine') }, 'fine');
		log.error('plain failure');
		await Sentry.flush(1000);
		expect(events().map((event) => (event.message as string) ?? '')).toEqual(['plain failure']);
	});
});

describe('an unhandled rejection', () => {
	it('is reported as fatal and ends the process, as Node does without a listener', async () => {
		items.length = 0;
		const exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const others = process.listeners('unhandledRejection');
		const sentryListeners = others.filter((listener) => listener.name === 'sendUnhandledPromise');
		expect(sentryListeners).toHaveLength(1);
		// Vitest listens too and would fail the run for the rejection this test raises itself.
		process.removeAllListeners('unhandledRejection');
		process.on('unhandledRejection', sentryListeners[0]);
		try {
			process.emit('unhandledRejection', drizzleError(), Promise.resolve());
			await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
		} finally {
			process.removeAllListeners('unhandledRejection');
			for (const listener of others) process.on('unhandledRejection', listener);
			exit.mockRestore();
			error.mockRestore();
		}
		const reported = events();
		expect(reported).toHaveLength(1);
		expect(reported[0].level).toBe('fatal');
		expect(JSON.stringify(reported[0])).not.toContain(NOTE_PATH);
	});
});
