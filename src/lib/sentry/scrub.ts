/**
 * What may reach Sentry ([decision 0087](wiki/decisions/0087-error-reports-and-server-logs-in-sentry.md)):
 * no note content, note titles or note paths, no IP address and no email address. Every event,
 * breadcrumb and log goes through these functions on the way out, in the server and in the
 * browser, so they hold no server or browser code.
 *
 * - Paths become route ids (`/notes/[...path]`), and every query string and fragment goes.
 * - Text loses the parameter list of a failed query, emails, IP addresses, URLs' paths and
 *   queries, and anything in quotes, where our errors put the paths and section titles they
 *   name (`Note not found: "a.md"`).
 * - Fields that carry an email's recipients, subject or text, a title or a body are replaced.
 * - Events keep no user, and of the request only its method and URL; stack frames keep no local
 *   variables and no page URL.
 */
import type { Breadcrumb, ErrorEvent, Log, StackFrame } from '@sentry/sveltekit';

/**
 * Every route of the app, as in `src/routes` without the route groups. A unit test compares the
 * list with the directory, so a new route has to be added here.
 */
export const ROUTE_IDS = [
	'/',
	'/[icon=icon]',
	'/account-deleted',
	'/ajuda/conector',
	'/comparar',
	'/connect',
	'/consultores',
	'/convite/[code]',
	'/design',
	'/dev/email-tick',
	'/email/unsubscribe/[token]',
	'/empresas',
	'/equipas',
	'/erros',
	'/eventos/[...path]',
	'/export/note/[...path]',
	'/export/notebook.zip',
	'/folder/[...path]',
	'/fundadores',
	'/healthz',
	'/history/[...path]',
	'/ligar/[client]',
	'/locale',
	'/login',
	'/login/provider',
	'/login/review',
	'/logout',
	'/manifest.webmanifest',
	'/mcp',
	'/migrar',
	'/modelos/[name]',
	'/note-size',
	'/notes',
	'/notes-sidebar',
	'/notes-stamp',
	'/notes/[...path]',
	'/precos',
	'/privacidade',
	'/robots.txt',
	'/search',
	'/self-hosted',
	'/settings',
	'/settings/activity',
	'/settings/admin',
	'/settings/connections',
	'/settings/data',
	'/settings/data/delete',
	'/settings/folders',
	'/settings/plan',
	'/settings/plan/cancel',
	'/settings/sharing',
	'/settings/sign-in',
	'/settings/skills',
	'/settings/skills/[name]',
	'/settings/team',
	'/settings/team/audit.csv',
	'/settings/team/history/[...path]',
	'/settings/team/space.zip',
	'/setup',
	'/setup/done',
	'/shared',
	'/skills/[name]',
	'/skills/[name]/edit',
	'/sitemap.xml',
	'/stripe/checkout',
	'/stripe/webhook',
	'/suspended',
	'/termos',
	'/trash',
	'/usos/projetos',
	'/usos/trabalho',
	'/voltar'
] as const;

/** Paths outside `src/routes` whose rest names an API or a built file, never a person's data. */
const FIXED_PREFIXES = ['/.well-known/', '/_app/'];

/** A file name the icon route answers for (src/params.ts lists the exact names). */
const ICON_SEGMENT = '[\\w.-]+\\.(?:ico|svg|png)';

const KNOWN = new Set<string>(ROUTE_IDS);

/** Each route with a parameter, as a pattern for its paths, the most specific first. */
const PARAM_ROUTES = ROUTE_IDS.filter((id) => id.includes('['))
	.map((id) => {
		const source = id
			.split('/')
			.map((segment) => {
				if (segment === '[icon=icon]') return ICON_SEGMENT;
				if (segment.startsWith('[...')) return '.*';
				if (segment.startsWith('[')) return '[^/]+';
				return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
			})
			.join('/');
		return { id, pattern: new RegExp(`^${source.replace(/\/\.\*$/, '(?:/.*)?')}$`) };
	})
	.sort((a, b) => b.id.replace(/\[[^\]]*\]/g, '').length - a.id.replace(/\[[^\]]*\]/g, '').length);

/**
 * The words of the paths Better Auth serves under `/api/auth/` in this app (`callback`,
 * `magic-link`), as opposed to an id, a provider or a token. A unit test compares the list with
 * the endpoints of `auth`, so a new plugin or endpoint has to be added here.
 */
export const AUTH_WORDS: ReadonlySet<string> = new Set([
	'.well-known',
	'account-info',
	'admin',
	'authorize',
	'callback',
	'change-email',
	'change-password',
	'check-verification-otp',
	'client',
	'clients',
	'confirm',
	'consent',
	'continue',
	'create-client',
	'delete-client',
	'delete-consent',
	'delete-passkey',
	'delete-user',
	'email',
	'email-otp',
	'end-session',
	'error',
	'forget-password',
	'generate-authenticate-options',
	'generate-register-options',
	'get-access-token',
	'get-client',
	'get-clients',
	'get-consent',
	'get-consents',
	'get-session',
	'introspect',
	'jwks',
	'link-social',
	'list-accounts',
	'list-sessions',
	'list-user-passkeys',
	'magic-link',
	'oauth-authorization-server',
	'oauth2',
	'ok',
	'openid-configuration',
	'passkey',
	'public-client',
	'public-client-prelogin',
	'refresh-token',
	'register',
	'request-email-change',
	'request-password-reset',
	'reset-password',
	'resources',
	'revoke',
	'revoke-other-sessions',
	'revoke-session',
	'revoke-sessions',
	'rotate-keys',
	'rotate-secret',
	'send-verification-email',
	'send-verification-otp',
	'sign-in',
	'sign-out',
	'sign-up',
	'social',
	'token',
	'unlink-account',
	'update-client',
	'update-consent',
	'update-passkey',
	'update-session',
	'update-user',
	'userinfo',
	'verify',
	'verify-authentication',
	'verify-email',
	'verify-password',
	'verify-registration'
]);

/**
 * An `/api/auth/` path with every segment that is not one of `AUTH_WORDS` replaced by `[param]`,
 * and whatever follows `reset-password` too (its path carries the reset token).
 */
function authPattern(path: string): string {
	const segments = path.slice('/api/auth/'.length).split('/');
	return `/api/auth/${segments
		.map((segment, i) =>
			segment === '' || (AUTH_WORDS.has(segment) && segments[i - 1] !== 'reset-password')
				? segment
				: '[param]'
		)
		.join('/')}`;
}

/** The route id of a path; a path of no route becomes `/[unknown]`. */
export function routePattern(pathname: string): string {
	const path = pathname.split(/[?#]/)[0] || '/';
	if (KNOWN.has(path)) return path;
	const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
	if (KNOWN.has(trimmed) && !trimmed.includes('[')) return trimmed;
	if (path.startsWith('/api/auth/')) return authPattern(path);
	if (FIXED_PREFIXES.some((prefix) => path.startsWith(prefix))) return path;
	return PARAM_ROUTES.find(({ pattern }) => pattern.test(path))?.id ?? '/[unknown]';
}

/** A URL with its path as a route id and without its query and fragment; relative ones too. */
export function scrubUrl(value: string): string {
	try {
		const url = new URL(value, 'http://relative.invalid');
		const path = routePattern(url.pathname);
		return url.origin === 'http://relative.invalid' ? path : `${url.origin}${path}`;
	} catch {
		return '[url]';
	}
}

const URL_IN_TEXT = /\bhttps?:\/\/[^\s"'<>()]+/gi;
/**
 * Quoted values. First V8's `(reading 'x')` and `(setting 'x')` with an identifier-like property
 * name, matched whole so that they stay (any other name there can come from data). Then
 * double-quoted values, and single-quoted ones, which start at a quote that does not follow a
 * word character (so not an apostrophe inside a word) and run to the last quote of the line that
 * is not followed by a word character, inner apostrophes included (`'Caderno d'Ana.md'`); with
 * no such quote, to the last quote of the line (`'secret'x`).
 */
const QUOTED =
	/\((?:reading|setting) '[A-Za-z_$][\w$]{0,40}'\)|"[^"\n]{0,2000}"|(?<!\w)'(?:[^\n]{0,2000}'(?!\w)|[^\n]{0,2000}')/gu;
/** An email address, also with its `@` percent-encoded and with letters of any alphabet. */
const EMAIL = /[\p{L}\p{N}._%+-]+(?:@|%40)[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu;
/** Drizzle ends a failed query's message with `\nparams: <values>`, which can span lines. */
const PARAMS_PART = /\nparams: [\s\S]*$/;
const IPV4 = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const IPV6 =
	/\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b|(?:\b[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6})?::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,6}\b)?/gi;
/** A path of the app that holds a note path or a secret, inside a sentence. */
const PRIVATE_PATH_IN_TEXT = new RegExp(
	`(^|[\\s'(=:,])(/(?:settings/team/history|notes|folder|history|export/note|convite|email/unsubscribe)/[^\\s'"<>)]*)`,
	'g'
);

/**
 * Text without a failed query's parameter list, emails, IP addresses, private paths, URLs'
 * queries or quoted values.
 */
export function scrubText(text: string): string {
	return text
		.replace(PARAMS_PART, '')
		.replace(URL_IN_TEXT, (url) => scrubUrl(url))
		.replace(PRIVATE_PATH_IN_TEXT, (_, before: string, path: string) => before + routePattern(path))
		.replace(QUOTED, (quoted) => {
			if (quoted.startsWith('(')) return quoted;
			return quoted.startsWith('"') ? '"[redacted]"' : "'[redacted]'";
		})
		.replace(EMAIL, '[email]')
		.replace(IPV4, '[ip]')
		.replace(IPV6, (match) => (match === '::' ? match : '[ip]'));
}

/** Fields whose value is a person's data whatever it holds. */
const PRIVATE_KEYS =
	/^(?:to|cc|bcc|recipients?|subject|text|html|body|content|title|heading|email|emails|address|ip|ip_address|clientip|client_ip|cookies?|headers|authorization|args|arguments|data|query|q|params|query_string|notepath|paths|folder|name)$/i;

/** Contexts the SDK fills in itself (`os.name`, `runtime.name`): their `name` is not ours. */
const SDK_CONTEXTS = new Set(['os', 'runtime', 'browser', 'culture', 'app']);

const MAX_DEPTH = 8;

/**
 * A copy of a value for Sentry: strings through `scrubText`, URL fields through `scrubUrl`, a
 * `path` that is not a URL path (a note path) and the fields of `PRIVATE_KEYS` replaced.
 */
export function scrubValue(value: unknown, key = '', depth = 0): unknown {
	if (key && PRIVATE_KEYS.test(key)) return '[redacted]';
	if (typeof value === 'string') {
		if (/(?:url|uri|href)$/i.test(key)) return scrubUrl(value);
		if (/^(?:path|pathname|route)$/i.test(key)) {
			return value.startsWith('/') ? routePattern(value) : '[redacted]';
		}
		return scrubText(value);
	}
	if (typeof value !== 'object' || value === null) return value;
	if (depth >= MAX_DEPTH) return '[depth]';
	if (Array.isArray(value)) return value.map((item) => scrubValue(item, '', depth + 1));
	return Object.fromEntries(
		Object.entries(value).map(([k, v]) => [k, scrubValue(v, k, depth + 1)])
	);
}

/** A breadcrumb for Sentry, or null: clicks and key presses name what is on the page. */
export function scrubBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
	if (breadcrumb.category?.startsWith('ui.')) return null;
	const out: Breadcrumb = { ...breadcrumb };
	if (out.message) out.message = scrubText(out.message);
	if (out.data) {
		if (out.category === 'navigation') {
			const { from, to } = out.data as { from?: unknown; to?: unknown };
			out.data = {
				...(typeof from === 'string' ? { from: scrubUrl(from) } : {}),
				...(typeof to === 'string' ? { to: scrubUrl(to) } : {})
			};
		} else {
			out.data = scrubValue(out.data) as Breadcrumb['data'];
		}
	}
	return out;
}

/** A route id in a transaction name such as `GET /notes/[...path]`. */
function scrubTransaction(name: string): string {
	const match = name.match(/^([A-Z]+ )?(\/\S*)$/);
	return match ? `${match[1] ?? ''}${routePattern(match[2])}` : scrubText(name);
}

/**
 * A stack frame without its local variables, which could hold anything, and with a page URL as
 * its file (an inline script, or an error event that has no stack, is located by the page's
 * address) reduced to its route id. Built files under `/_app/` keep their URL, so the source
 * maps find them, and so do the server's file system paths.
 */
function scrubFrame(frame: StackFrame): StackFrame {
	const copy = { ...frame };
	delete copy.vars;
	for (const key of ['filename', 'abs_path'] as const) {
		const value = copy[key];
		if (value && /^https?:/i.test(value)) copy[key] = scrubUrl(value);
	}
	return copy;
}

/** An error event for Sentry. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
	const out: ErrorEvent = { ...event };
	delete out.user;
	if (out.request) {
		const { url, method } = out.request;
		out.request = { ...(url ? { url: scrubUrl(url) } : {}), ...(method ? { method } : {}) };
	}
	if (out.transaction) out.transaction = scrubTransaction(out.transaction);
	if (out.message) out.message = scrubText(out.message);
	if (out.logentry) {
		out.logentry = {
			...(out.logentry.message ? { message: scrubText(out.logentry.message) } : {}),
			...(out.logentry.params ? { params: scrubValue(out.logentry.params) as unknown[] } : {})
		};
	}
	if (out.exception?.values) {
		out.exception = {
			...out.exception,
			values: out.exception.values.map((exception) => ({
				...exception,
				...(exception.value ? { value: scrubText(exception.value) } : {}),
				...(exception.mechanism?.data
					? {
							mechanism: {
								...exception.mechanism,
								data: scrubValue(exception.mechanism.data) as Record<string, string>
							}
						}
					: {}),
				...(exception.stacktrace?.frames
					? {
							stacktrace: {
								...exception.stacktrace,
								frames: exception.stacktrace.frames.map(scrubFrame)
							}
						}
					: {})
			}))
		};
	}
	if (out.breadcrumbs) {
		out.breadcrumbs = out.breadcrumbs
			.map(scrubBreadcrumb)
			.filter((breadcrumb): breadcrumb is Breadcrumb => breadcrumb !== null);
	}
	if (out.extra) out.extra = scrubValue(out.extra) as ErrorEvent['extra'];
	if (out.contexts) {
		out.contexts = Object.fromEntries(
			Object.entries(out.contexts).map(([name, context]) => [
				name,
				SDK_CONTEXTS.has(name) ? context : scrubValue(context, name)
			])
		) as ErrorEvent['contexts'];
	}
	if (out.tags) out.tags = scrubValue(out.tags) as ErrorEvent['tags'];
	return out;
}

/**
 * Lines that carry a secret in their text: the setup code of a new install, and the emails of
 * the personal-use mode, sign-in links included. They stay in the server's own log only.
 */
const SECRET_LINES = ['SETUP REQUIRED', 'email not sent (no SMTP)'];

/** A log for Sentry, or null. The SDK's own attributes (`sentry.*`) stay as they are. */
export function scrubLog(log: Log): Log | null {
	const message = String(log.message);
	if (SECRET_LINES.some((line) => message.includes(line))) return null;
	const attributes = Object.fromEntries(
		Object.entries(log.attributes ?? {}).map(([key, value]) => [
			key,
			key.startsWith('sentry.') || key.startsWith('pino.') ? value : scrubValue(value, key)
		])
	);
	return { ...log, message: scrubText(message), attributes };
}
