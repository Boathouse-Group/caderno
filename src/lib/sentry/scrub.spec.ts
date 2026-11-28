import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Breadcrumb, ErrorEvent, Log } from '@sentry/sveltekit';
import { describe, expect, it } from 'vitest';
import { privacyOptions } from './options.ts';
import {
	ROUTE_IDS,
	routePattern,
	scrubBreadcrumb,
	scrubEvent,
	scrubLog,
	scrubText,
	scrubUrl
} from './scrub.ts';

const NOTE_PATH = 'Projects/Plano secreto.md';
const ENCODED = encodeURIComponent('Plano secreto');
const TITLE = 'Plano secreto';
const EMAIL = 'ana.silva@example.com';
const IPV4 = '203.0.113.77';
const IPV6 = '2001:db8::7334';

/** Everything that must never reach Sentry, as it would appear in a payload. */
const FORBIDDEN = [
	NOTE_PATH,
	'Projects',
	ENCODED,
	TITLE,
	EMAIL,
	IPV4,
	IPV6,
	'tok_secret',
	'ABC123'
];

function expectClean(value: unknown): void {
	const json = JSON.stringify(value);
	for (const forbidden of FORBIDDEN) expect(json, forbidden).not.toContain(forbidden);
}

/** The route ids of `src/routes`, without route groups. */
function routeIdsOnDisk(): string[] {
	const root = path.resolve('src/routes');
	const ids = new Set<string>();
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir)) {
			const full = path.join(dir, entry);
			if (statSync(full).isDirectory()) walk(full);
			else if (
				entry.startsWith('+') &&
				!entry.startsWith('+layout') &&
				!entry.startsWith('+error')
			) {
				const id = path
					.relative(root, dir)
					.split(path.sep)
					.filter((segment) => segment && !/^\(.*\)$/.test(segment))
					.join('/');
				ids.add(`/${id}`);
			}
		}
	};
	walk(root);
	return [...ids].sort();
}

describe('route patterns', () => {
	it('lists every route of src/routes', () => {
		expect([...ROUTE_IDS].sort()).toEqual(routeIdsOnDisk());
	});

	it('turn paths with note paths, codes and tokens into their route ids', () => {
		expect(routePattern(`/notes/Projects/${ENCODED}.md`)).toBe('/notes/[...path]');
		expect(routePattern('/folder/Projects')).toBe('/folder/[...path]');
		expect(routePattern(`/history/Projects/${ENCODED}.md`)).toBe('/history/[...path]');
		expect(routePattern(`/settings/team/history/${ENCODED}.md`)).toBe(
			'/settings/team/history/[...path]'
		);
		expect(routePattern(`/export/note/${ENCODED}.md`)).toBe('/export/note/[...path]');
		expect(routePattern('/convite/ABC123')).toBe('/convite/[code]');
		expect(routePattern('/email/unsubscribe/tok_secret')).toBe('/email/unsubscribe/[token]');
		expect(routePattern('/ligar/claude')).toBe('/ligar/[client]');
		expect(routePattern('/favicon.ico')).toBe('/[icon=icon]');
	});

	it('keep static routes and fixed paths, and hide the rest', () => {
		expect(routePattern('/')).toBe('/');
		expect(routePattern('/notes')).toBe('/notes');
		expect(routePattern('/settings/team/')).toBe('/settings/team');
		expect(routePattern('/export/notebook.zip')).toBe('/export/notebook.zip');
		expect(routePattern('/api/auth/callback/google')).toBe('/api/auth/callback/google');
		expect(routePattern('/_app/immutable/entry/app.js')).toBe('/_app/immutable/entry/app.js');
		expect(routePattern(`/${ENCODED}`)).toBe('/[unknown]');
		expect(routePattern('/notes/[...path]')).toBe('/notes/[...path]');
	});

	it('drop the query and fragment of URLs, relative or absolute', () => {
		expect(scrubUrl(`https://caderno.io/notes/${ENCODED}.md?q=${EMAIL}#top`)).toBe(
			'https://caderno.io/notes/[...path]'
		);
		expect(scrubUrl(`/search?q=${ENCODED}`)).toBe('/search');
		expect(scrubUrl('/api/auth/magic-link/verify?token=tok_secret')).toBe(
			'/api/auth/magic-link/verify'
		);
	});
});

describe('text', () => {
	it('loses emails, addresses, quoted paths and titles, and private paths', () => {
		const text = scrubText(
			`Note not found: "${NOTE_PATH}" for ${EMAIL} from ${IPV4} and ${IPV6}; GET /notes/${ENCODED}.md failed; ` +
				`see https://caderno.io/convite/ABC123?x=1 and No section titled "${TITLE}"`
		);
		expectClean(text);
		expect(text).toBe(
			'Note not found: "[redacted]" for [email] from [ip] and [ip]; GET /notes/[...path] failed; ' +
				'see https://caderno.io/convite/[code] and No section titled "[redacted]"'
		);
	});

	it('keeps times, versions and code', () => {
		expect(
			scrubText("Cannot read properties of undefined (reading 'x') at 14:06:22 in v22.12.0")
		).toBe("Cannot read properties of undefined (reading 'x') at 14:06:22 in v22.12.0");
	});
});

describe('events', () => {
	const event: ErrorEvent = {
		type: undefined,
		event_id: 'e1',
		message: `Saving "${NOTE_PATH}" failed`,
		transaction: `GET /notes/${ENCODED}.md`,
		user: { id: 'u1', email: EMAIL, ip_address: IPV4 },
		request: {
			url: `https://caderno.io/notes/Projects/${ENCODED}.md?edit=1`,
			method: 'POST',
			headers: { cookie: 'session=tok_secret', 'x-forwarded-for': IPV4, referer: '/notes/x' },
			cookies: { session: 'tok_secret' },
			data: { content: `# ${TITLE}` },
			query_string: `q=${EMAIL}`
		},
		exception: {
			values: [
				{
					type: 'NoteError',
					value: `Note not found: "${NOTE_PATH}"`,
					stacktrace: {
						frames: [{ filename: 'app:///server/chunks/service.js', vars: { path: NOTE_PATH } }]
					}
				}
			]
		},
		breadcrumbs: [
			{ category: 'ui.click', message: `a[title="${TITLE}"]` },
			{
				category: 'navigation',
				data: { from: `/notes/${ENCODED}.md`, to: '/convite/ABC123?ref=1' }
			},
			{ category: 'fetch', data: { url: `/notes/${ENCODED}.md?/save`, method: 'POST' } },
			{ category: 'console', message: `saved for ${EMAIL}`, data: { arguments: [TITLE] } }
		],
		extra: { path: NOTE_PATH, to: EMAIL, subject: TITLE, clientIp: IPV4 },
		contexts: { os: { name: 'Linux' }, runtime: { name: 'node', version: 'v22.12.0' } },
		tags: { route: `/notes/${ENCODED}.md` }
	};

	it('come out without note content, titles, paths, emails or addresses', () => {
		const out = scrubEvent(structuredClone(event));
		expectClean(out);
		expect(out.user).toBeUndefined();
		expect(out.request).toEqual({ url: 'https://caderno.io/notes/[...path]', method: 'POST' });
		expect(out.transaction).toBe('GET /notes/[...path]');
		expect(out.exception?.values?.[0].value).toBe('Note not found: "[redacted]"');
		expect(out.exception?.values?.[0].stacktrace?.frames?.[0]).toEqual({
			filename: 'app:///server/chunks/service.js'
		});
		expect(out.breadcrumbs?.map((b) => b.category)).toEqual(['navigation', 'fetch', 'console']);
		expect(out.breadcrumbs?.[0].data).toEqual({ from: '/notes/[...path]', to: '/convite/[code]' });
		expect(out.breadcrumbs?.[1].data).toEqual({ url: '/notes/[...path]', method: 'POST' });
		expect(out.contexts?.runtime).toEqual({ name: 'node', version: 'v22.12.0' });
	});

	it('leave the event it was given alone', () => {
		const copy = structuredClone(event);
		scrubEvent(copy);
		expect(copy).toEqual(event);
	});
});

describe('breadcrumbs', () => {
	it('drop clicks and key presses, and scrub the rest as they are recorded', () => {
		expect(scrubBreadcrumb({ category: 'ui.input', message: TITLE })).toBeNull();
		const http: Breadcrumb = {
			type: 'http',
			category: 'http',
			data: {
				url: `https://accounts.example.com/token?code=tok_secret&email=${EMAIL}`,
				status_code: 200
			}
		};
		const out = scrubBreadcrumb(http);
		expectClean(out);
		expect(out?.data).toEqual({ url: 'https://accounts.example.com/[unknown]', status_code: 200 });
	});
});

describe('logs', () => {
	it('keep the line and the SDK attributes, and lose the private fields', () => {
		const log: Log = {
			level: 'error',
			message: `saving a note from the site failed for ${EMAIL}`,
			attributes: {
				'sentry.origin': 'auto.log.pino',
				'pino.logger.level': 50,
				msg: `saving "${NOTE_PATH}" failed`,
				path: NOTE_PATH,
				method: 'POST',
				err: {
					type: 'NoteError',
					message: `Note not found: "${NOTE_PATH}"`,
					stack: `NoteError: Note not found: "${NOTE_PATH}"\n    at save (/app/build/server/chunks/x.js:1:2)`
				},
				to: EMAIL,
				subject: TITLE,
				text: `Your code is ABC123`,
				clientIp: IPV4
			}
		};
		const out = scrubLog(log);
		expectClean(out);
		expect(out?.message).toBe('saving a note from the site failed for [email]');
		expect(out?.attributes?.['sentry.origin']).toBe('auto.log.pino');
		expect(out?.attributes?.method).toBe('POST');
		expect(out?.attributes?.path).toBe('[redacted]');
		expect((out?.attributes?.err as { stack: string }).stack).toContain(
			'/app/build/server/chunks/x.js:1:2'
		);
	});

	it('turn a URL path into its route id', () => {
		const out = scrubLog({
			level: 'error',
			message: 'unhandled error',
			attributes: { path: `/notes/${ENCODED}.md` }
		});
		expect(out?.attributes?.path).toBe('/notes/[...path]');
	});

	it('never send the lines that carry a setup code or a sign-in link', () => {
		expect(
			scrubLog({
				level: 'warn',
				message: 'SETUP REQUIRED: open https://x/setup and enter the setup code ABC123'
			})
		).toBeNull();
		expect(
			scrubLog({ level: 'warn', message: 'email not sent (no SMTP): written here instead' })
		).toBeNull();
	});
});

describe('the shared options', () => {
	it('collect nothing about the person or the request, and trace nothing', () => {
		const options = privacyOptions('https://key@o1.ingest.de.sentry.io/2', false);
		expect(options.dataCollection).toMatchObject({
			userInfo: false,
			cookies: false,
			httpHeaders: false,
			httpBodies: [],
			urlQueryParams: false,
			stackFrameVariables: false
		});
		expect(options).not.toHaveProperty('tracesSampleRate');
		expect(options).not.toHaveProperty('tracesSampler');
		expect(options).not.toHaveProperty('replaysSessionSampleRate');
		expect(options.beforeSend).toBe(scrubEvent);
		expect(options.beforeSendLog).toBe(scrubLog);
		expect(options.beforeBreadcrumb).toBe(scrubBreadcrumb);
	});
});
