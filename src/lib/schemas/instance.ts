import { z } from 'zod';

/** Splits the sign-up allow list ("ana@example.com, @example.org") into lowercase entries. */
export function parseAllowList(text: string | undefined): string[] {
	return (text ?? '')
		.split(/[\s,;]+/)
		.map((entry) => entry.trim().toLowerCase())
		.filter(Boolean);
}

const domainEntry = /^@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** An allow-list entry is an email address or `@domain`. */
export function validAllowEntry(entry: string): boolean {
	return domainEntry.test(entry) || z.email().safeParse(entry).success;
}

/** Whether an email matches the allow list, by full address or by `@domain`. */
export function allowListMatches(list: string[], email: string): boolean {
	const address = email.trim().toLowerCase();
	return list.some((entry) =>
		entry.startsWith('@') ? address.endsWith(entry) : entry === address
	);
}

function isLoopback(hostname: string): boolean {
	return (
		hostname === 'localhost' ||
		hostname.endsWith('.localhost') ||
		hostname === '[::1]' ||
		/^127(\.\d{1,3}){3}$/.test(hostname)
	);
}

/**
 * A public address: an origin without a path, on https. Plain http only on this machine:
 * the MCP authorization server (Better Auth) refuses any other http resource at start.
 */
export function validPublicAddress(value: string): boolean {
	const url = URL.parse(value);
	if (!url || url.search || url.hash || (url.pathname !== '/' && url.pathname !== '')) {
		return false;
	}
	return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url.hostname));
}

/**
 * The issuer of an OpenID Connect provider: https, or plain http on this machine (a test
 * provider). Its discovery document lives under it, so it may have a path.
 */
export function validIssuer(value: string): boolean {
	const url = URL.parse(value);
	if (!url || url.search || url.hash || url.username || url.password) return false;
	return url.protocol === 'https:' || (url.protocol === 'http:' && isLoopback(url.hostname));
}

export const setupCodeSchema = z.object({ code: z.string().trim().min(1).max(100) });

export const setupAdminSchema = z.object({
	name: z.string().trim().min(1).max(80),
	email: z.email().max(254)
});

/** The instance settings, as the setup wizard and the admin's settings page edit them. */
export const instanceSettingsSchema = z
	.object({
		appName: z.string().trim().min(1).max(60),
		origin: z.string().trim().refine(validPublicAddress, 'invalid_address'),
		signups: z.enum(['invite-only', 'open']),
		signupAllow: z
			.string()
			.max(4000)
			.default('')
			.refine((text) => parseAllowList(text).every(validAllowEntry), 'invalid_entries'),
		/** Who may create a team: the instance admin, everyone, or nobody. */
		teamCreation: z.enum(['admin', 'everyone', 'off']).default('admin'),
		mail: z.enum(['smtp', 'log']),
		smtpHost: z.string().trim().max(253).default(''),
		smtpPort: z.number().int().min(1).max(65535).default(587),
		/** STARTTLS on a submission port, or TLS from the first byte (port 465). */
		smtpSecurity: z.enum(['starttls', 'tls']).default('starttls'),
		smtpUser: z.string().trim().max(254).default(''),
		/** Empty keeps the saved password, when the server, port and user are unchanged. */
		smtpPass: z.string().max(500).default(''),
		/** The boot id read from `<address>/healthz`: proof that a changed address reaches this app. Not saved. */
		originProof: z.string().max(100).default(''),
		mailFrom: z.string().trim().max(254).default(''),
		/** Where the test email goes. Not saved. */
		testTo: z.union([z.email().max(254), z.literal('')]).default(''),
		/** Sign-in with a provider: off, Google, or another OpenID Connect provider. */
		signInProvider: z.enum(['off', 'google', 'oidc']).default('off'),
		oidcIssuer: z.string().trim().max(500).default(''),
		oidcName: z.string().trim().max(40).default(''),
		oidcClientId: z.string().trim().max(500).default(''),
		/** Empty keeps the saved secret, when the provider and the client id are unchanged. */
		oidcClientSecret: z.string().max(500).default('')
	})
	.superRefine((value, ctx) => {
		if (value.signInProvider !== 'off' && !value.oidcClientId) {
			ctx.addIssue({ code: 'custom', path: ['oidcClientId'], message: 'required' });
		}
		if (value.signInProvider === 'oidc' && !validIssuer(value.oidcIssuer)) {
			ctx.addIssue({ code: 'custom', path: ['oidcIssuer'], message: 'invalid_issuer' });
		}
		if (value.mail !== 'smtp') return;
		if (!value.smtpHost) ctx.addIssue({ code: 'custom', path: ['smtpHost'], message: 'required' });
		if (!value.mailFrom.includes('@')) {
			ctx.addIssue({ code: 'custom', path: ['mailFrom'], message: 'invalid_sender' });
		}
	});

export type InstanceSettingsInput = z.infer<typeof instanceSettingsSchema>;

/** What a save or a test email reports back to the settings form. */
export type SettingsMessage =
	| { kind: 'saved' }
	| { kind: 'restarting'; boot: string; next: string }
	| { kind: 'restart-by-hand' }
	| { kind: 'address-unverified' }
	| { kind: 'not-savable' }
	| { kind: 'sign-in-again' }
	| { kind: 'test-sent'; to: string }
	| { kind: 'test-failed'; reason: string }
	| { kind: 'test-needs-address' };
