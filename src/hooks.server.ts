import { building, dev } from '$app/env';
import { devToolsEnabled } from '#lib/server/dev-tools.ts';
import { svelteKitHandler } from 'better-auth/svelte-kit';
import {
	type Handle,
	type HandleServerError,
	type ServerInit,
	sequence
} from '@sveltejs/kit/hooks';
import { auth } from '#lib/server/auth.ts';
import { rootDiscoveryResponse } from '#lib/server/discovery.ts';
import {
	anonymousRegistration,
	REGISTRATION_PATH
} from '#lib/server/oauth-clients/registration.ts';
import { closeDatabase, runMigrations } from '#lib/server/db/index.ts';
import { logger } from '#lib/server/logger.ts';
import { startEmailScheduler, stopEmailScheduler } from '#lib/server/emails/engine.ts';
import { shutDownOnSignal } from '#lib/server/shutdown.ts';
import { closePostHog, postHogEnabled } from '#lib/server/posthog.ts';
import { PUBLIC_SENTRY_DSN } from '$app/env/public';
import { logOnlyMail } from '#lib/server/mail.ts';
import { warnTeamsWithoutCheckout } from '#lib/server/teams/checkout-warning.ts';
import { checkStripeConfig, checkStripeKeys } from '#lib/server/billing/stripe-sync.ts';
import { ensureReviewAccount } from '#lib/server/review-account.ts';
import { isSameOrigin, isSetupPath } from '#lib/server/instance/browser-origin.ts';
import { announceSetup, setupRequired } from '#lib/server/instance/setup.ts';
import {
	forgetProcess,
	registerProcess,
	SHUTDOWN_FORGET_WAIT_MS
} from '#lib/server/instance/processes.ts';
import { within } from '#lib/server/within.ts';
import { ensureConfiguredAdmin } from '#lib/server/admin/admins.ts';
import {
	isSuspended,
	SUSPENDED_PAGE,
	suspendedAnswer,
	suspendedForbidden
} from '#lib/server/admin/suspension.ts';
import { isRedirect, redirect } from '@sveltejs/kit';
import { redirectResponse } from '#lib/server/redirect-response.ts';
import { followRenames } from '#lib/server/sharing/owner-rename.ts';
import { normalizeStoredMountNames } from '#lib/server/sharing/sharing.ts';
import { returnUnchangedCopiesOnce } from '#lib/server/skills/copies.ts';
import {
	CLIENT_IP_HEADER,
	resolveClientIp,
	socketAddress,
	trustedProxyList
} from '#lib/server/rate-limit/client-ip.ts';
import { EMAIL_SCHEDULER, OPENAI_APPS_CHALLENGE, ORIGIN, TRUSTED_PROXIES } from '$app/env/private';
import { getTextDirection } from '#lib/paraglide/runtime.js';
import { paraglideMiddleware } from '#lib/paraglide/server.js';
import { languageTag, withOurLocales } from '#lib/locale.ts';
import { isIconPath } from '#lib/icons.ts';

/**
 * Sentry, only with a DSN: without one its code is never loaded and nothing is sent (decision
 * 0087). It starts here, before the first request; `sentryHandle` comes first in `handle`.
 */
const sentry = PUBLIC_SENTRY_DSN && !building ? await import('#lib/server/sentry.ts') : undefined;

export const init: ServerInit = async () => {
	if (building) return;
	// Half a Stripe configuration stops the start before anything is applied.
	checkStripeKeys();
	await runMigrations();
	logger.info('database migrations applied');
	// After the migrations, which make its table; a process refused here has migrated already.
	await registerProcess();
	const renamed = await normalizeStoredMountNames();
	if (renamed) logger.info({ renamed }, 'mount names brought to the safe form');
	await followRenames();
	const returned = await returnUnchangedCopiesOnce();
	if (returned) logger.info({ returned }, 'unchanged copies of built-in skills sent to the bin');
	await ensureReviewAccount();
	await ensureConfiguredAdmin();
	await announceSetup();
	if (logOnlyMail) {
		logger.warn(
			'NO SMTP CONFIGURED: personal-use mode. Sign-in links are written to this log, so anyone who can read it can sign in as anyone. Set SMTP_HOST to send emails.'
		);
	}
	if (devToolsEnabled && !dev) {
		logger.warn(
			'DEV_TOOLS IS ON: anyone signed in can simulate a failed payment and run the email scheduler as of any moment for their own account. Never in production.'
		);
	}
	await warnTeamsWithoutCheckout();
	checkStripeConfig();
	if (EMAIL_SCHEDULER) startEmailScheduler();
	shutDownOnSignal(
		{
			stopScheduler: stopEmailScheduler,
			// The row goes first, since it needs the pool, but never for longer than its bound.
			closeDatabase: async () => {
				try {
					const outcome = await within(forgetProcess(), SHUTDOWN_FORGET_WAIT_MS);
					if (outcome === 'timed out') logger.warn('the app process row was not deleted in time');
				} finally {
					await closeDatabase();
				}
			},
			closeSentry: sentry?.closeSentry,
			closePostHog: postHogEnabled ? closePostHog : undefined
		},
		// adapter-node handles these two signals in production; `vite dev` handles its own.
		{ signals: dev ? [] : ['SIGTERM', 'SIGINT'] }
	);
};

/**
 * Unexpected errors are logged through our logger, which keeps the values of a failed query
 * (client addresses among them) out of the line; SvelteKit's default would print the raw error.
 * Expected ones (404s, `error()` calls) stay unlogged, as by default. The page's answer is
 * SvelteKit's own. With Sentry, unexpected errors and 5xx errors are also reported there.
 */
const logUnexpected: HandleServerError = ({ kind, error, event }) => {
	if (kind !== 'unknown') return;
	logger.error(
		{ err: error, method: event.request.method, path: event.url.pathname },
		'unhandled error'
	);
};

export const handleError: HandleServerError = sentry
	? sentry.withSentry(logUnexpected)
	: logUnexpected;

/**
 * The language: the switch's cookie, else the browser's language when it is one of ours in any
 * region (pt-BR opens in pt-pt), else English (vite.config.ts, src/lib/locale.ts).
 */
const handleParaglide: Handle = ({ event, resolve }) =>
	paraglideMiddleware(withOurLocales(event.request), ({ request, locale }) => {
		return resolve(
			{ ...event, request },
			{
				transformPageChunk: ({ html }) =>
					html
						.replace('%paraglide.lang%', languageTag(locale))
						.replace('%paraglide.dir%', getTextDirection(locale))
			}
		);
	});

const handleBetterAuth: Handle = async ({ event, resolve }) => {
	const session = await auth.api.getSession({ headers: event.request.headers });

	if (session) {
		event.locals.session = session.session;
		event.locals.user = session.user;
	}

	// A suspended account sees only the notice and the export; every write is refused here,
	// before any route or Better Auth's own handler runs.
	if (session && (await isSuspended(session.user.id))) {
		event.locals.suspended = true;
		const answer = suspendedAnswer({ path: event.url.pathname, method: event.request.method });
		if (answer === 'forbidden') return suspendedForbidden();
		if (answer === 'notice') redirect(303, SUSPENDED_PAGE);
	}

	return svelteKitHandler({ event, resolve, auth, building });
};

/**
 * OAuth discovery documents (RFC 8414, RFC 9728) live at the origin root, outside
 * Better Auth's base path. Its request hook serves them, so hand those requests over;
 * the authorization server's documents are also served at the bare root.
 * Dynamic registration is always anonymous: a browser's session cookie never makes the
 * new client someone's own (only manual clients from the settings belong to a person).
 */
const handleWellKnown: Handle = ({ event, resolve }) => {
	const path = event.url.pathname;
	const rootDocument = rootDiscoveryResponse(path, event.request);
	if (rootDocument) return rootDocument;
	if (path.startsWith('/.well-known/oauth-')) return auth.handler(event.request);
	if (path === REGISTRATION_PATH) {
		return auth.handler(anonymousRegistration(event.request, path));
	}
	// Domain verification for the ChatGPT apps directory, when a token is configured.
	if (path === '/.well-known/openai-apps-challenge' && OPENAI_APPS_CHALLENGE) {
		return new Response(OPENAI_APPS_CHALLENGE, { headers: { 'content-type': 'text/plain' } });
	}
	return resolve(event);
};

const FORM_TYPES = ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'];
const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Cross-site form submissions are refused, as SvelteKit does by default. Better Auth's
 * routes are left to its own origin checks: the OAuth token, revocation and
 * introspection endpoints receive server-to-server form posts without an Origin header.
 * The MCP endpoint is protected by its bearer token. Unsubscribe links carry their own
 * secret token and mail clients post to them without an Origin (RFC 8058).
 */
const handleCsrf: Handle = ({ event, resolve }) => {
	const { request, url } = event;
	const type = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
	const isForm = !type || FORM_TYPES.includes(type);
	if (
		MUTATING.has(request.method) &&
		isForm &&
		!url.pathname.startsWith('/api/auth/') &&
		url.pathname !== '/mcp' &&
		!url.pathname.startsWith('/email/unsubscribe/') &&
		!isSameOrigin(request, url)
	) {
		return new Response(`Cross-site ${request.method} form submissions are forbidden`, {
			status: 403
		});
	}
	return resolve(event);
};

/**
 * Until a self-hosted install has its first admin, only the setup wizard answers: nobody
 * else can sign up, sign in or reach the notebook. The magic-link check stays open for the
 * admin the wizard signs in, /healthz for container health checks, /locale, the language
 * switch the wizard shows too, and the icons the wizard's pages link to.
 */
const handleSetup: Handle = async ({ event, resolve }) => {
	const path = event.url.pathname;
	if (
		isSetupPath(path) ||
		path === '/healthz' ||
		path === '/locale' ||
		isIconPath(path) ||
		path === '/api/auth/magic-link/verify' ||
		!(await setupRequired())
	) {
		return resolve(event);
	}
	const wantsPage =
		event.request.method === 'GET' && event.request.headers.get('accept')?.includes('text/html');
	if (wantsPage) return new Response(null, { status: 303, headers: { location: '/setup' } });
	return Response.json({ error: 'setup_required' }, { status: 503 });
};

/** Addresses of pages that moved: old links and bookmarks land on the new page. */
const MOVED: Record<string, string> = { '/settings/instance': '/settings/admin' };

const handleMoved: Handle = ({ event, resolve }) => {
	const to = MOVED[event.url.pathname.replace(/\/$/, '')];
	if (to) {
		return new Response(null, { status: 308, headers: { location: `${to}${event.url.search}` } });
	}
	return resolve(event);
};

const trustedProxies = trustedProxyList(TRUSTED_PROXIES);
/** A missing connection address is logged once per process. */
let missingAddressLogged = false;

/**
 * The client address, from the connection or, behind a trusted proxy, from X-Forwarded-For
 * (rate-limit/client-ip.ts). It goes to `locals.clientIp` and, replacing anything the client
 * sent, to the header Better Auth reads.
 */
const handleClientIp: Handle = ({ event, resolve }) => {
	// Without a connection address the request counts as one shared unknown client.
	const socket = socketAddress(
		() => event.getClientAddress(),
		(err) => {
			if (missingAddressLogged) return;
			missingAddressLogged = true;
			logger.debug({ err, path: event.url.pathname }, 'no client address; using the unknown one');
		}
	);
	const ip = resolveClientIp(socket, event.request.headers.get('x-forwarded-for'), trustedProxies);
	event.locals.clientIp = ip;
	const headers = new Headers(event.request.headers);
	headers.set(CLIENT_IP_HEADER, ip);
	return resolve({ ...event, request: new Request(event.request, { headers }) });
};

const httpsOrigin = new URL(ORIGIN).protocol === 'https:';

/**
 * Pages that check a new public address read `<address>/healthz` from the browser, so their
 * policy lets the page connect to other origins; every other page connects only to this one.
 */
const ADDRESS_CHECK_PAGES = new Set(['/setup', '/settings/admin']);

/**
 * Headers on every response, a redirect thrown by a later hook included (SvelteKit answers
 * those after the hooks, so it is answered here); the Content-Security-Policy of pages comes
 * from `kit.csp`.
 */
const handleSecurityHeaders: Handle = async ({ event, resolve }) => {
	let response: Response;
	try {
		response = await resolve(event);
	} catch (thrown) {
		if (!isRedirect(thrown)) throw thrown;
		response = redirectResponse(event, thrown);
	}
	const extra: Record<string, string> = {
		'x-frame-options': 'DENY',
		'referrer-policy': 'strict-origin-when-cross-origin',
		'x-content-type-options': 'nosniff'
	};
	// Only over https: on plain http (localhost, the first start) a browser would ignore it anyway.
	if (httpsOrigin) extra['strict-transport-security'] = 'max-age=31536000; includeSubDomains';
	const csp = response.headers.get('content-security-policy');
	if (csp && ADDRESS_CHECK_PAGES.has(event.url.pathname)) {
		extra['content-security-policy'] = csp.replace(
			"connect-src 'self'",
			"connect-src 'self' http: https:"
		);
	}
	try {
		for (const [name, value] of Object.entries(extra)) response.headers.set(name, value);
	} catch {
		// A response with immutable headers (one passed through from fetch): copy it first.
		response = new Response(response.body, response);
		for (const [name, value] of Object.entries(extra)) response.headers.set(name, value);
	}
	return response;
};

export const handle: Handle = sequence(
	...(sentry ? [sentry.sentryHandle] : []),
	handleSecurityHeaders,
	handleClientIp,
	handleCsrf,
	handleSetup,
	handleMoved,
	handleWellKnown,
	handleParaglide,
	handleBetterAuth
);
