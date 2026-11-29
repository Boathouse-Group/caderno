/**
 * A limit: at most `max` requests per `window` seconds for one key. With `lockout`, going
 * over the limit keeps the key refused for that many seconds after the last refused request.
 */
export interface RateRule {
	max: number;
	window: number;
	lockout?: number;
}

/**
 * The default limits, by name. RATE_LIMITS overrides any of them. They are high enough for
 * normal use (a company behind one address signing in on a Monday) and low enough that one
 * address or one account cannot send mail in bulk, guess a password or load the server.
 */
export const DEFAULT_RATE_LIMITS = {
	/** Sign-in links asked for on /login, per client address. */
	signin_ip: { max: 100, window: 15 * 60 },
	/** Sign-in links per recipient address, whoever asks. */
	signin_email: { max: 5, window: 15 * 60 },
	/** Sign-in codes typed on /login, per client address. */
	signin_code_ip: { max: 100, window: 15 * 60 },
	/**
	 * Sign-in codes typed for one address, whoever types them: the tries of a few codes (each
	 * allows 3), so asking for new codes does not buy more guesses.
	 */
	signin_code_email: { max: 10, window: 15 * 60 },
	/** Password attempts on /login/review, per client address. */
	password_ip: { max: 20, window: 15 * 60 },
	/** Password attempts per account, then locked for a while. */
	password_account: { max: 5, window: 15 * 60, lockout: 15 * 60 },
	/** Folder shares created, per owner. */
	share_owner: { max: 30, window: 60 * 60 },
	/** Shares of the same owner to the same address (each one sends an email again). */
	share_pair: { max: 3, window: 60 * 60 },
	/** Team invitations sent, per admin. */
	invite_sender: { max: 30, window: 60 * 60 },
	/** Invitations from the same admin to the same address: one, then a pause. */
	invite_pair: { max: 1, window: 10 * 60 },
	/** Messages from the companies contact form, per client address. */
	contact_ip: { max: 5, window: 60 * 60 },
	/** Zip exports (notebook, team space, audit log), per person. */
	export_user: { max: 10, window: 60 * 60 },
	/** Zip imports, per person. */
	import_user: { max: 10, window: 60 * 60 },
	/** MCP requests, per connection or API token. */
	mcp_connection: { max: 600, window: 60 },
	/** Error reports the browser sends through `/erros`, per client address. */
	error_report_ip: { max: 60, window: 60 },
	/** Analytics events and recordings the browser sends through `/eventos`, per client address. */
	analytics_ip: { max: 600, window: 60 },
	/*
	 * Better Auth's routes, per client address, where its own defaults do not fit. The OAuth
	 * token, registration, introspection and revocation endpoints are called server to server
	 * by assistant platforms, whose users share a few addresses: a limit per address meant for
	 * one person would refuse all of them at once. Codes, tokens and sign-in links are long
	 * random values, so these limits only keep a flood away.
	 */
	auth_token: { max: 600, window: 60 },
	auth_register: { max: 60, window: 60 },
	auth_introspect: { max: 600, window: 60 },
	auth_revoke: { max: 120, window: 60 },
	/**
	 * Opening sign-in links, per client address. Better Auth's default, 5 a minute, would stop
	 * an office behind one address on a Monday morning; the tokens cannot be guessed anyway.
	 */
	auth_magic_link_verify: { max: 120, window: 60 }
} satisfies Record<string, RateRule>;

/** The Better Auth paths each `auth_*` limit replaces Better Auth's own rule for. */
export const BETTER_AUTH_PATHS = {
	'/oauth2/token': 'auth_token',
	'/oauth2/register': 'auth_register',
	'/oauth2/introspect': 'auth_introspect',
	'/oauth2/revoke': 'auth_revoke',
	'/magic-link/verify': 'auth_magic_link_verify'
} as const satisfies Record<string, keyof typeof DEFAULT_RATE_LIMITS>;

export type RateLimitName = keyof typeof DEFAULT_RATE_LIMITS;

/**
 * Limits that stay in force with their default values when RATE_LIMITS is `off`: the tries at
 * a sign-in code, the only bound on guessing it besides the 3 tries each code allows.
 */
export const ALWAYS_ON_LIMITS: readonly RateLimitName[] = ['signin_code_email'];

/**
 * The rules in force: the defaults with the configured overrides, or null when limits are
 * off. An override for a name that does not exist is an error, so a typo does not go unseen.
 */
export function effectiveRules(
	configured: 'off' | Record<string, RateRule> | undefined
): Record<RateLimitName, RateRule> | null {
	if (configured === 'off') return null;
	const rules: Record<string, RateRule> = { ...DEFAULT_RATE_LIMITS };
	for (const [name, rule] of Object.entries(configured ?? {})) {
		if (!(name in DEFAULT_RATE_LIMITS)) {
			throw new Error(
				`RATE_LIMITS: unknown limit "${name}" (known: ${Object.keys(DEFAULT_RATE_LIMITS).join(', ')})`
			);
		}
		rules[name] = rule;
	}
	return rules;
}
