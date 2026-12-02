import { statSync } from 'node:fs';
import path from 'node:path';
import { defineEnvVars } from '@sveltejs/kit/env';
import { z } from 'zod';
import { ICON_NAMES } from './lib/icons.ts';

const optionalString = z.string().optional();

/** DEV_TOOLS: `on`, `off`, or unset (the default for the mode). Anything else is an error. */
export function parseDevTools(value: string | undefined): boolean | undefined {
	if (value === undefined || value === '') return undefined;
	if (value === 'on') return true;
	if (value === 'off') return false;
	throw new Error('DEV_TOOLS must be `on` or `off`');
}

/** An `on`/`off` switch that is off when unset. Anything else is an error. */
export function parseOnOff(name: string, value: string | undefined): boolean {
	if (value === undefined || value.trim() === '' || value.trim() === 'off') return false;
	if (value.trim() === 'on') return true;
	throw new Error(`${name} must be \`on\` or \`off\``);
}

const rateRule = z.object({
	max: z.int().positive(),
	window: z.int().positive(),
	lockout: z.int().positive().optional()
});

/** RATE_LIMITS: unset (the defaults), `off`, or a JSON object of rules by name. */
export function parseRateLimits(
	value: string | undefined
): 'off' | Record<string, z.infer<typeof rateRule>> | undefined {
	if (value === undefined || value.trim() === '') return undefined;
	if (value.trim() === 'off') return 'off';
	let parsed: unknown;
	try {
		parsed = JSON.parse(value);
	} catch {
		throw new Error('RATE_LIMITS must be `off` or a JSON object');
	}
	const result = z.record(z.string(), rateRule).safeParse(parsed);
	if (!result.success) {
		throw new Error(
			'RATE_LIMITS must map limit names to {"max": <requests>, "window": <seconds>, "lockout"?: <seconds>}'
		);
	}
	return result.data;
}

/**
 * BODY_SIZE_LIMIT, as adapter-node reads it: bytes, with an optional K, M or G suffix, or
 * `Infinity`. Unset: undefined (adapter-node then allows 512K; `vite dev` has no limit).
 */
export function parseBodySizeLimit(value: string | undefined): number | undefined {
	if (value === undefined || value.trim() === '') return undefined;
	if (value.trim() === 'Infinity') return Infinity;
	const match = value.trim().match(/^(\d+)([KMG]?)$/i);
	if (!match) throw new Error('BODY_SIZE_LIMIT must be bytes, e.g. `52M`, or `Infinity`');
	const unit = { '': 1, K: 1024, M: 1024 ** 2, G: 1024 ** 3 }[match[2].toUpperCase()]!;
	return Number(match[1]) * unit;
}

/** TRUSTED_PROXIES: addresses or CIDR ranges, separated by commas. */
export function parseTrustedProxies(value: string | undefined): string[] {
	const entries = (value ?? '')
		.split(',')
		.map((s) => s.trim())
		.filter(Boolean);
	for (const e of entries) {
		if (!/^[0-9a-fA-F:.]+(\/\d{1,3})?$/.test(e)) {
			throw new Error(`TRUSTED_PROXIES: "${e}" is not an IP address or a CIDR range`);
		}
	}
	return entries;
}

/**
 * APP_ICON_DIR: unset or empty (the Caderno icons), or a directory that holds every file of
 * `ICON_NAMES`. Returns its absolute path. A missing directory or file stops the start, so a
 * half-branded install never reaches anyone.
 */
export function parseIconDir(value: string | undefined): string | undefined {
	if (value === undefined || value.trim() === '') return undefined;
	const dir = path.resolve(value.trim());
	if (!isDirectory(dir)) throw new Error(`APP_ICON_DIR: "${dir}" is not a directory`);
	const missing = ICON_NAMES.filter((name) => !isFile(path.join(dir, name)));
	if (missing.length) {
		throw new Error(`APP_ICON_DIR: "${dir}" lacks ${missing.join(', ')}`);
	}
	return dir;
}

function isDirectory(location: string): boolean {
	try {
		return statSync(location).isDirectory();
	} catch {
		return false;
	}
}

function isFile(location: string): boolean {
	try {
		const stat = statSync(location);
		return stat.isFile() && stat.size > 0;
	} catch {
		return false;
	}
}

/**
 * PUBLIC_SENTRY_DSN: unset or empty (no error reporting), or a Sentry DSN,
 * `https://<public key>@<host>/<project id>`. Anything else stops the start.
 */
export function parseSentryDsn(value: string | undefined): string | undefined {
	if (value === undefined || value.trim() === '') return undefined;
	const message = 'PUBLIC_SENTRY_DSN must be a Sentry DSN, https://<key>@<host>/<project id>';
	let url: URL;
	try {
		url = new URL(value.trim());
	} catch {
		throw new Error(message);
	}
	if (url.protocol !== 'https:' || !url.username || url.password || url.search || url.hash) {
		throw new Error(message);
	}
	if (!/^(\/[\w.-]+)*\/\d+$/.test(url.pathname)) throw new Error(message);
	return url.href;
}

/**
 * PUBLIC_POSTHOG_KEY: unset or empty (no product analytics), or a PostHog project key,
 * `phc_<letters and digits>`. Anything else stops the start.
 */
export function parsePostHogKey(value: string | undefined): string | undefined {
	if (value === undefined || value.trim() === '') return undefined;
	if (!/^phc_[A-Za-z0-9_-]{1,200}$/.test(value.trim())) {
		throw new Error('PUBLIC_POSTHOG_KEY must be a PostHog project key, phc_…');
	}
	return value.trim();
}

/** Where PostHog receives events when PUBLIC_POSTHOG_HOST is unset: its EU cloud. */
export const POSTHOG_EU_HOST = 'https://eu.i.posthog.com';

/**
 * PUBLIC_POSTHOG_HOST: the origin of the PostHog instance, `https://…` with no path, or
 * `http://localhost:<port>` for a local one. Unset or empty: the EU cloud.
 */
export function parsePostHogHost(value: string | undefined): string {
	if (value === undefined || value.trim() === '') return POSTHOG_EU_HOST;
	const message = 'PUBLIC_POSTHOG_HOST must be an origin, e.g. https://eu.i.posthog.com';
	let url: URL;
	try {
		url = new URL(value.trim());
	} catch {
		throw new Error(message);
	}
	const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
	const plainHttp = url.protocol === 'http:' && local;
	if ((url.protocol !== 'https:' && !plainHttp) || url.username || url.password) {
		throw new Error(message);
	}
	if (url.pathname !== '/' || url.search || url.hash) throw new Error(message);
	return url.origin;
}

/**
 * STRIPE_SECRET_KEY: unset or empty (simulated billing), or a Stripe test-mode key, secret
 * (`sk_test_…`) or restricted (`rk_test_…`). A live key stops the start: live payments wait
 * for a later decision (decision 0129).
 */
export function parseStripeKey(value: string | undefined): string | undefined {
	if (value === undefined || value.trim() === '') return undefined;
	const key = value.trim();
	if (/^(sk|rk)_live_/.test(key)) {
		throw new Error('STRIPE_SECRET_KEY: live keys are refused; use a test-mode key');
	}
	if (!/^(sk|rk)_test_[A-Za-z0-9]+$/.test(key)) {
		throw new Error('STRIPE_SECRET_KEY must be a Stripe test-mode key, sk_test_… or rk_test_…');
	}
	return key;
}

/** STRIPE_WEBHOOK_SECRET: unset or empty, or the signing secret of a webhook endpoint, `whsec_…`. */
export function parseStripeWebhookSecret(value: string | undefined): string | undefined {
	if (value === undefined || value.trim() === '') return undefined;
	if (!/^whsec_[A-Za-z0-9]+$/.test(value.trim())) {
		throw new Error('STRIPE_WEBHOOK_SECRET must be a webhook signing secret, whsec_…');
	}
	return value.trim();
}

/** SUPPORT_EMAIL: an email address, or empty for none. */
export const supportEmail = z.preprocess(
	(value: string | undefined) => value || undefined,
	z.email().optional()
);

export const variables = defineEnvVars({
	DATABASE_URL: {
		description: 'PostgreSQL connection string, e.g. `postgres://user:pass@localhost:5432/db`.',
		schema: z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// URL')
	},
	ORIGIN: {
		description:
			'Public base URL of the app, e.g. `https://notes.example.com`. Used as OAuth issuer and MCP resource.',
		schema: z.url()
	},
	BETTER_AUTH_SECRET: {
		description: 'Secret for signing sessions and OAuth state. At least 32 random characters.',
		schema: z.string().min(32)
	},
	SMTP_HOST: {
		description:
			'SMTP server host for outgoing email. Empty: personal-use mode, where emails (sign-in links included) are written to the server log instead.',
		schema: optionalString
	},
	SMTP_PORT: {
		description: 'SMTP server port.',
		schema: (value) => {
			const port = Number(value ?? 587);
			if (!Number.isInteger(port) || port <= 0) throw new Error('SMTP_PORT must be a port number');
			return port;
		}
	},
	SMTP_SECURE: {
		description:
			'`true` for implicit TLS (port 465). Otherwise STARTTLS is negotiated, and required when SMTP_USER is set.',
		schema: (value) => value === 'true'
	},
	SMTP_USER: {
		description: 'SMTP username. Leave empty for no authentication.',
		schema: optionalString
	},
	SMTP_PASS: { description: 'SMTP password.', schema: optionalString },
	MAIL_FROM: {
		description: 'Sender address, e.g. `Notebook <hello@example.com>`.',
		schema: z.string().default('Notebook <no-reply@localhost>')
	},
	PLANS_CONFIG: {
		description:
			'Path to the JSON file with the plans of the hosted service (see config/plans.example.json). Unset on self-hosted installs: no limits.',
		schema: optionalString
	},
	SIGNUPS: {
		description:
			'Who may create an account: `open` (anyone) or `invite-only` (people a member shared a folder with, and the addresses in SIGNUP_ALLOW). Unset: open on the hosted service, invite-only on a self-hosted install. Only the first value: once an admin saves the sign-ups in the Admin tab, the database wins.',
		schema: z.preprocess((value) => value || undefined, z.enum(['open', 'invite-only']).optional())
	},
	SIGNUP_ALLOW: {
		description:
			'With invite-only sign-ups: emails and `@domain` entries, separated by commas, that may create an account. Like SIGNUPS, only the first value: once an admin saves the sign-ups in the Admin tab, the saved list wins.',
		schema: optionalString
	},
	ADMIN_EMAIL: {
		description:
			"Optional. The email of an account that is always an admin of the installation (the Admin tab in the settings). It becomes an admin when the app starts and whenever it signs in, and cannot be removed in the tab while it is set here. ASCII only (a look-alike address would match another account). On a self-hosted install it is also, with the setup wizard's admin, the only admin who may change the email server and the sign-in provider. Unset: admins come only from the setup wizard and the Admin tab.",
		schema: z.preprocess(
			(value: string | undefined) => value?.trim() || undefined,
			z
				.email()
				.refine((value) => /^[!-~]+$/.test(value), 'ADMIN_EMAIL must be ASCII')
				.optional()
		)
	},
	NO_LIMITS: {
		description:
			'Optional. `on` removes every plan limit for everyone (the Admin tab shows it, and cannot change it). `off` or unset: the plans in PLANS_CONFIG apply. Any other value stops the start. Admins never have limits either way.',
		schema: (value) => parseOnOff('NO_LIMITS', value)
	},
	APP_VERSION: {
		description:
			'The version of the running app, shown in the Admin tab. The image sets it to the commit it was built from. Unset: the tab shows "dev" under `pnpm dev` and that the version is unknown in a build.',
		schema: optionalString
	},
	TEAM_CREATION: {
		description:
			'Who may create a team on a self-hosted install: `admin` (the instance admin, the default), `everyone` or `off`. Teams there have no trial, checkout or seat limit. Ignored on the hosted service, where the team plan in PLANS_CONFIG decides.',
		schema: z.preprocess(
			(value) => value || undefined,
			z.enum(['admin', 'everyone', 'off']).default('admin')
		)
	},
	SETTINGS_FILE: {
		description:
			'JSON file where the setup wizard and the instance settings page save their choices; scripts/start.ts loads it at start. Unset: settings cannot be saved from the app.',
		schema: optionalString
	},
	SETTINGS_FROM_ENV: {
		description:
			'Set by scripts/start.ts: the settings fixed by the environment, shown read-only in the app.',
		schema: optionalString
	},
	SETTINGS_RESTART: {
		description:
			'Set by scripts/start.ts (`on`): the app may exit so that it starts again with new settings.',
		schema: (value) => value === 'on'
	},
	AUTH_SECRET_FROM_FILE: {
		description:
			'Set by scripts/start.ts (`on`): BETTER_AUTH_SECRET comes from the settings file, generated or saved there, and not from the environment.',
		schema: (value) => value === 'on'
	},
	EMAIL_FLOWS_CONFIG: {
		description:
			'Optional JSON file that overrides lifecycle email categories, delays and on/off (see src/lib/server/emails/flows.ts).',
		schema: optionalString
	},
	EMAIL_SCHEDULER: {
		description: '`off` stops the timed lifecycle emails in this process (tests, extra instances).',
		schema: (value) => value !== 'off'
	},
	DEV_TOOLS: {
		description:
			'`on` turns on development-only tools: simulating a failed payment and running the email scheduler at a chosen moment (`POST /dev/email-tick`). `off` turns them off. Unset: on under `pnpm dev`, off in a build. Any other value stops the start. Never on in production.',
		schema: parseDevTools
	},
	PRICING_CONFIG: {
		description:
			"Optional JSON file with the public prices: a currency and, per plan, the amounts of a month and a year and whether they include VAT, and optionally the other products' prices for the comparison page under `comparison` (see config/pricing.example.json). Without it the pricing page shows the plans without prices, and the comparison page has no prices section.",
		schema: optionalString
	},
	STRIPE_SECRET_KEY: {
		description:
			'Optional. A Stripe test-mode API key (`sk_test_…` or `rk_test_…`): checkouts, renewals, failed payments and seat changes go through Stripe Billing, with the product of each plan from `stripeProduct` in PRICING_CONFIG. Needs STRIPE_WEBHOOK_SECRET. A live key stops the start. Unset: billing is simulated, as on a self-hosted install.',
		schema: parseStripeKey
	},
	STRIPE_WEBHOOK_SECRET: {
		description:
			'Signing secret (`whsec_…`) of the Stripe webhook endpoint that sends events to `/stripe/webhook`. Required with STRIPE_SECRET_KEY; the start stops when one is set without the other.',
		schema: parseStripeWebhookSecret
	},
	CONTACT_EMAIL: {
		description:
			'Where the "Talk to us" form for companies is sent. Without it the form is hidden.',
		schema: optionalString
	},
	SUPPORT_EMAIL: {
		description:
			'Address people write to for help, shown in the connector documentation and the Reply-To of every email the app sends to people, e.g. `support@example.com`. Unset or empty: the documentation has no support line, and replies go to MAIL_FROM.',
		schema: supportEmail
	},
	BODY_SIZE_LIMIT: {
		description:
			"The largest request body the production server (adapter-node) accepts, e.g. `52M`: the zip import needs its 50 MB and the form around it. The image, compose file and Helm chart set `52M`. Unset: adapter-node's 512K. The import page states the smaller of this and the import's own limit.",
		schema: parseBodySizeLimit
	},
	TRUSTED_PROXIES: {
		description:
			'Reverse proxies whose X-Forwarded-For header is believed, as IP addresses or CIDR ranges separated by commas, e.g. `10.42.0.0/16` for an ingress controller. The client address is the right-most address in X-Forwarded-For that is not one of these proxies, read only when the request itself comes from one of them. Unset: no proxy is trusted and the client address is the address of the connection.',
		schema: parseTrustedProxies
	},
	RATE_LIMITS: {
		description:
			'Overrides the request limits (src/lib/server/rate-limit/rules.ts) as a JSON object, e.g. `{"signin_ip":{"max":60,"window":900}}`: `max` requests per `window` seconds, and for password attempts a `lockout` in seconds. `off` turns every limit off, Better Auth\'s included, except the tries at a sign-in code per address (`signin_code_email`), which stay at their defaults: they are the only bound on guessing a 6-digit code. Unset: the defaults.',
		schema: parseRateLimits
	},
	APP_ICON_DIR: {
		description:
			'Directory on the server with the brand icons, replacing the Caderno ones: favicon.ico (16, 32 and 48 px), favicon.svg, favicon-48.png, icon.svg, icon-192.png, icon-512.png and apple-touch-icon.png. They are served at the root, and the web app manifest and the connector icons point at them. The start stops when the directory or one of the files is missing. Unset: the Caderno icons. The email logo is not part of it.',
		schema: parseIconDir
	},
	OPENAI_APPS_CHALLENGE: {
		description:
			'Token served at /.well-known/openai-apps-challenge to prove domain control to the ChatGPT apps directory.',
		schema: optionalString
	},
	REVIEW_ACCOUNT_EMAIL: {
		description:
			'Email of the account directory reviewers sign in with, using REVIEW_ACCOUNT_PASSWORD instead of a magic link. Unset: off.',
		schema: optionalString
	},
	REVIEW_ACCOUNT_PASSWORD: {
		description: 'Password of the review account, at least 16 characters. Unset: off.',
		schema: (value) => {
			if (value && value.length < 16)
				throw new Error('REVIEW_ACCOUNT_PASSWORD must have at least 16 characters');
			return value || undefined;
		}
	},
	OIDC_CLIENT_ID: {
		description:
			'Client id of the OpenID Connect provider people may sign in with (Google by default, see OIDC_ISSUER). Sign-in with a provider is on only when OIDC_CLIENT_ID and OIDC_CLIENT_SECRET are both set.',
		schema: optionalString
	},
	OIDC_CLIENT_SECRET: {
		description:
			'Client secret of the OpenID Connect provider. Unset: sign-in with a provider is off.',
		schema: optionalString
	},
	OIDC_ISSUER: {
		description:
			'Issuer of the OpenID Connect provider, e.g. `https://keycloak.example.com/realms/home`; its discovery document is read from `<issuer>/.well-known/openid-configuration`. Unset: Google (`https://accounts.google.com`).',
		schema: z.preprocess((value) => value || undefined, z.url().optional())
	},
	OIDC_NAME: {
		description:
			'Name of the provider on the sign-in button, e.g. `Keycloak`. Unset: `Google` for Google, otherwise the host of OIDC_ISSUER.',
		schema: optionalString
	},
	PUBLIC_SOURCE_URL: {
		description:
			'Public repository of the source code, linked from the site footer and the self-hosted page.',
		public: true,
		schema: z.url().default('https://github.com/Boathouse-Group/caderno')
	},
	PUBLIC_APP_NAME: {
		description: 'Product name shown in the UI, emails and connector instructions.',
		public: true,
		schema: z.string().min(1).default('Caderno')
	},
	PUBLIC_SENTRY_DSN: {
		description:
			'Sentry DSN for error reports and server logs, e.g. `https://<key>@o1.ingest.de.sentry.io/2`. Unset or empty: off, and the app loads no Sentry code and sends nothing. Public: the browser reports through the app (`/erros`), which forwards only to this DSN.',
		public: true,
		schema: parseSentryDsn
	},
	PUBLIC_POSTHOG_KEY: {
		description:
			'PostHog project key for product analytics and session replay with every text and input masked, e.g. `phc_…`. Unset or empty: off, and the app loads no PostHog code and sends nothing. Public: the browser sends through the app (`/eventos`), which forwards to PUBLIC_POSTHOG_HOST.',
		public: true,
		schema: parsePostHogKey
	},
	PUBLIC_POSTHOG_HOST: {
		description:
			'Origin of the PostHog instance that receives the events, e.g. `https://eu.i.posthog.com`. Unset: the EU cloud. Used only with PUBLIC_POSTHOG_KEY.',
		public: true,
		schema: parsePostHogHost
	}
});
