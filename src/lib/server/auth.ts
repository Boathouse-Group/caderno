import { ORIGIN, BETTER_AUTH_SECRET } from '$app/env/private';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { emailOTP, genericOAuth, jwt, magicLink } from 'better-auth/plugins';
import { passkey } from '@better-auth/passkey';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { mcp } from '@better-auth/mcp';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { getRequestEvent } from '$app/server';
import { APIError, createAuthMiddleware, getSessionFromCtx } from 'better-auth/api';
import { isFreshSignIn, needsRecentSignIn } from '#lib/server/instance/fresh-sign-in.ts';
import { notifyPasskeyAdded } from '#lib/server/sign-in/passkey-email.ts';
import { passkeyNameRefused } from '#lib/schemas/settings.ts';
import { consentCallClient } from '#lib/server/oauth-flow.ts';
import { RECENT_SIGN_IN_REQUIRED } from '#lib/recent-sign-in.ts';
import { isReviewAccount, reviewAccountEnabled } from '#lib/server/review-account.ts';
import { db } from '#lib/server/db/index.ts';
import * as schema from '#lib/server/db/schema.ts';
import { sendSignInEmail } from '#lib/server/emails.ts';
import { SIGN_IN_CODE_LENGTH, SIGN_IN_MINUTES } from '#lib/schemas/auth.ts';
import {
	createSignInCode,
	discardSignInLinks,
	EMAIL_OTP_HTTP_PATHS,
	hashSignInCode,
	MAGIC_LINK_HTTP_PATHS,
	SIGN_IN_CODE_ATTEMPTS
} from '#lib/server/sign-in/code.ts';
import { pendingConnectionForSession } from '#lib/server/connections.ts';
import { appPaths } from '#lib/paths.ts';
import { attachPendingShares } from '#lib/server/sharing/sharing.ts';
import { markFirstSignIn, markWelcomeDue } from '#lib/server/onboarding/milestones.ts';
import { createDemoFolder } from '#lib/server/onboarding/demo.ts';
import { emailPreferences, setEmailLocale } from '#lib/server/emails/engine.ts';
import { cookieName, getLocale, toLocale } from '#lib/paraglide/runtime.js';
import { logBetterAuth, logger } from '#lib/server/logger.ts';
import { captureSignInLink } from '#lib/server/instance/sign-in-link.ts';
import { accountRefusal, maySendSignInLink } from '#lib/server/instance/signups.ts';
import { recordRefusedSignUp, requestPath } from '#lib/server/posthog.ts';
import { isTeamOwnerEmail } from '#lib/server/teams/state.ts';
import { routePattern } from '#lib/sentry/scrub.ts';
import { ensureConfiguredAdmin } from '#lib/server/admin/admins.ts';
import { signInProvider } from '#lib/server/sign-in/provider.ts';
import { EMAIL_UNVERIFIED, SIGNUP_CLOSED } from '#lib/server/sign-in/errors.ts';
import { accountLinking, maySignIn } from '#lib/server/sign-in/rules.ts';
import { INVITE_COOKIE, inviterByCode, recordAcceptedInvite } from '#lib/server/plans/plans.ts';
import { betterAuthRules, betterAuthStorage, rateRules } from '#lib/server/rate-limit/limiter.ts';
import { CLIENT_IP_HEADER } from '#lib/server/rate-limit/client-ip.ts';
import {
	CLIENT_MANAGEMENT_PATHS,
	clientPrivileges,
	withDefaultResource
} from '#lib/server/oauth-clients/policy.ts';

/** Set by the sign-in page when the person ticks the marketing consent. */
export const MARKETING_COOKIE = 'marketing_consent';

/** A new account's Demo folder; a failure never stops the sign-up. */
async function addDemoFolder(userId: string, locale: string): Promise<void> {
	await createDemoFolder(userId, locale).catch((err: unknown) =>
		logger.error({ err }, 'Demo folder not created')
	);
}

/**
 * The language in the request's language cookie. Every sign-in comes from a request (a form
 * action of the sign-in page or the wizard, or Better Auth's handler); none outside one.
 */
function chosenLanguage(): string | undefined {
	try {
		return toLocale(getRequestEvent().cookies.get(cookieName));
	} catch {
		return undefined;
	}
}

/** Error codes of the hook's refusals in `hooks.before`. */
export const INVALID_PASSKEY_NAME = 'INVALID_PASSKEY_NAME';
export const PENDING_CONNECTION_OTHER_CLIENT = 'PENDING_CONNECTION_OTHER_CLIENT';

/** The MCP endpoint is the protected resource every access token is bound to. */
export const mcpResource = new URL(appPaths.mcp, ORIGIN).href;

export const auth = betterAuth({
	baseURL: ORIGIN,
	secret: BETTER_AUTH_SECRET,
	database: drizzleAdapter(db, { provider: 'pg', schema }),
	// The JWT plugin's own /token route is not part of the OAuth flow. Client management is
	// reached only through the settings page (auth.api), never over HTTP. The sign-in email is
	// asked for, and its code checked, only by the sign-in page, the setup wizard and the
	// instance settings (sign-in/code.ts); the link's check stays open.
	disabledPaths: [
		'/token',
		// Consent is given and refused only on the connect page, through the consent route.
		'/oauth2/update-consent',
		...CLIENT_MANAGEMENT_PATHS,
		...EMAIL_OTP_HTTP_PATHS,
		...MAGIC_LINK_HTTP_PATHS
	],
	// Better Auth's own limits on its routes, counted in PostgreSQL with our other limits
	// (shared by every instance), keyed by the client address our request hook resolved.
	rateLimit: {
		enabled: rateRules !== null,
		customStorage: betterAuthStorage,
		customRules: betterAuthRules()
	},
	advanced: { ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] } },
	// Better Auth's own errors (a failed session insert, say) go through our logger, which keeps
	// the values of a failed query out of the line; its default writes the raw error to the console.
	logger: {
		log: (level, message, ...args) => logBetterAuth(logger, level, message, args)
	},
	// Passwords exist only for the review account; nobody signs up with one.
	emailAndPassword: { enabled: reviewAccountEnabled, disableSignUp: true },
	// A provider identity joins an account with the same email only on verified emails.
	account: { accountLinking },
	hooks: {
		before: createAuthMiddleware(async (ctx) => {
			const body = ctx.body as { email?: unknown } | undefined;
			if (ctx.path === '/sign-in/email' && !isReviewAccount(body?.email)) {
				throw new APIError('UNAUTHORIZED', { message: 'Invalid email or password' });
			}
			// A new passkey or a yes to an assistant (new access), and ending sessions of the
			// account: only a sign-in from the last few minutes may do it.
			if (needsRecentSignIn(ctx.path, ctx.body)) {
				const current = await getSessionFromCtx(ctx);
				if (current?.session && !isFreshSignIn(current.session)) {
					throw new APIError('FORBIDDEN', {
						message: 'A recent sign-in is needed',
						code: RECENT_SIGN_IN_REQUIRED
					});
				}
			}
			// The name of a passkey ends up in an email: the settings page's own rule holds here too.
			if (ctx.path === '/passkey/verify-registration') {
				const name = (ctx.body as { name?: unknown } | undefined)?.name;
				if (name !== undefined && (typeof name !== 'string' || passkeyNameRefused(name))) {
					throw new APIError('BAD_REQUEST', {
						message: 'The passkey name is too long or has control characters',
						code: INVALID_PASSKEY_NAME
					});
				}
			}
			// The connection set up on the connect page is for the client it was set up for: a call
			// that continues or accepts another client's request never picks it up.
			const requestedClient = consentCallClient(ctx.path, ctx.body);
			if (requestedClient !== undefined) {
				const current = await getSessionFromCtx(ctx);
				const pending = current?.session
					? await pendingConnectionForSession(current.session.id)
					: undefined;
				if (pending && pending.clientId !== requestedClient) {
					throw new APIError('BAD_REQUEST', {
						message: 'The connection being set up is for another client',
						code: PENDING_CONNECTION_OTHER_CLIENT
					});
				}
			}
			// A token request without `resource` is for the one resource we protect.
			if (ctx.path === '/oauth2/token') {
				const body = ctx.body as Record<string, unknown> | undefined;
				const filled = withDefaultResource(body, mcpResource);
				if (body && filled) body.resource = filled.resource;
			}
		}),
		after: createAuthMiddleware((ctx) => {
			// The account's email hears of every new passkey, after it is stored.
			if (ctx.path === '/passkey/verify-registration') {
				void notifyPasskeyAdded(ctx.context.returned);
			}
			return Promise.resolve();
		})
	},
	databaseHooks: {
		user: {
			create: {
				// Who may sign up: the setup wizard's admin first, then SIGNUPS, and always with a
				// verified email (instance/signups.ts). Magic links and the provider both pass here.
				before: async (candidate) => {
					const refusal = await accountRefusal(candidate);
					if (refusal === 'signup_closed') {
						// A provider's callback (a refused email address never gets a code or a link).
						// The provider's sign-in starts only from the sign-in page.
						if (requestPath()?.includes('/callback/')) {
							recordRefusedSignUp({
								source: 'provider',
								page: appPaths.login,
								locale: getLocale()
							});
						}
						throw new APIError('FORBIDDEN', {
							message: 'Sign-ups on this instance are by invitation',
							code: SIGNUP_CLOSED
						});
					}
					if (refusal === 'email_unverified') {
						throw new APIError('FORBIDDEN', {
							message: 'The sign-in provider did not verify this email address',
							code: EMAIL_UNVERIFIED
						});
					}
				},
				// Folders shared with this email before the account existed appear at once.
				after: async (created) => {
					await markFirstSignIn(created.id);
					// The review account is created at start, outside any request: its Demo is in English.
					if (isReviewAccount(created.email)) {
						await addDemoFolder(created.id, 'en');
						return;
					}
					const event = getRequestEvent();
					// Language of the sign-up, and the separate marketing consent ticked on the sign-in page.
					await emailPreferences(created.id, {
						locale: getLocale(),
						marketing: event.cookies.get(MARKETING_COOKIE) === '1'
					});
					// The email tick sends the welcome email, so SMTP never holds up the sign-up.
					await markWelcomeDue(created.id);
					await addDemoFolder(created.id, getLocale());
					event.cookies.delete(MARKETING_COOKIE, { path: '/' });
					const owners = await attachPendingShares(created.id, created.email);
					// An accepted invitation earns the inviter more room: a shared folder, or an invite link.
					const code = event.cookies.get(INVITE_COOKIE);
					const inviter = code ? await inviterByCode(code) : null;
					for (const id of new Set([...owners, ...(inviter ? [inviter] : [])])) {
						await recordAcceptedInvite(id, created.id);
					}
				}
			}
		},
		session: {
			create: {
				// Nobody signs in as the account that owns a team space, by any method.
				before: (session) => {
					if (!maySignIn(session.userId)) {
						throw new APIError('FORBIDDEN', { message: 'This account cannot sign in' });
					}
					return Promise.resolve();
				},
				// Signing in by the code ends the links of that address. The account ADMIN_EMAIL
				// names becomes an admin when it signs in, if it was created after the start.
				after: async (session, ctx) => {
					await discardSignInLinks(session.userId, ctx?.path);
					await ensureConfiguredAdmin(session.userId).catch((err: unknown) =>
						logger.error({ err }, 'admin from the configuration not added')
					);
					// Emails follow the language chosen in the switch before this sign-in.
					const chosen = chosenLanguage();
					if (chosen) {
						await setEmailLocale(session.userId, chosen).catch((err: unknown) =>
							logger.warn({ err }, 'email language not stored at sign-in')
						);
					}
				}
			}
		}
	},
	plugins: [
		// Sign-in with one OpenID Connect provider (Google by default), only when configured.
		...(signInProvider
			? [
					genericOAuth({
						config: [
							{
								providerId: signInProvider.id,
								name: signInProvider.name,
								discoveryUrl: signInProvider.discoveryUrl,
								// Identity comes from the ID token, checked against the provider's keys.
								requireIdTokenVerification: true,
								clientId: signInProvider.clientId,
								clientSecret: signInProvider.clientSecret,
								scopes: ['openid', 'email', 'profile'],
								pkce: true
							}
						]
					})
				]
			: []),
		// Passkeys are added by a signed-in person and never create an account.
		passkey({
			rpID: new URL(ORIGIN).hostname,
			rpName: PUBLIC_APP_NAME,
			origin: new URL(ORIGIN).origin
		}),
		// One sign-in email carries a code and a link, made here: the link by this plugin, the
		// code by the email OTP plugin below.
		magicLink({
			expiresIn: SIGN_IN_MINUTES * 60,
			// Links are stored hashed, so the table holds nothing that opens one.
			storeToken: 'hashed',
			sendMagicLink: async ({ email, url, metadata }) => {
				// The setup wizard signs its admin in with the link itself.
				if (captureSignInLink(metadata, url)) return;
				// A code for every address, sent or not (as the link's token, stored before this
				// runs), so a typed code gets the same answers whether or not the address may sign in.
				const code = await createSignInCode(email);
				// No email for an address that may not sign up; the page looks the same either way.
				if (!(await maySendSignInLink(email))) {
					logger.info('sign-in email not sent: sign-ups are by invitation');
					const path = requestPath();
					if (path && !isTeamOwnerEmail(email)) {
						recordRefusedSignUp({ source: 'email', page: routePattern(path), locale: getLocale() });
					}
					return;
				}
				// Sent in the background: the answer takes as long, and says as much, for every
				// address, so the response does not tell which addresses may sign in.
				void sendSignInEmail(email, { url, code }).catch((err: unknown) =>
					logger.error({ err }, 'sign-in email not sent')
				);
			}
		}),
		// The code of the sign-in email. Its HTTP routes are closed (disabledPaths), so nothing
		// sends a code but the sender above, and nothing checks one but the sign-in page.
		emailOTP({
			otpLength: SIGN_IN_CODE_LENGTH,
			expiresIn: SIGN_IN_MINUTES * 60,
			allowedAttempts: SIGN_IN_CODE_ATTEMPTS,
			storeOTP: { hash: hashSignInCode },
			sendVerificationOTP: () =>
				Promise.reject(new Error('Sign-in codes are sent only with the sign-in email'))
		}),
		jwt({ disableSettingJwtHeader: true }),
		mcp({
			resource: mcpResource,
			loginPage: appPaths.login,
			consentPage: appPaths.connect,
			scopes: ['openid', 'profile', 'email', 'offline_access'],
			// Tokens only on behalf of a person: discovery, the token endpoint and registration
			// all follow this list. A `client_credentials` token has no connection.
			grantTypes: ['authorization_code', 'refresh_token'],
			allowDynamicClientRegistration: true,
			allowUnauthenticatedClientRegistration: true,
			clientRegistrationDefaultApplicationType: 'infer',
			// Manual clients: created, rotated and deleted by their owner in the settings. Their
			// secrets are stored only as a hash and never expire.
			clientPrivileges,
			storeClientSecret: 'hashed',
			// Every authorization becomes a connection with its own name and
			// scope, chosen on the connect page before the client gets a code.
			postLogin: {
				page: appPaths.connect,
				shouldRedirect: async ({ session, isContinuation }) => {
					if (!isContinuation) return true;
					return !(await pendingConnectionForSession(session.id));
				},
				consentReferenceId: async ({ session }) => {
					const pending = await pendingConnectionForSession(session.id);
					if (!pending) throw new Error('No connection is being set up for this session');
					return pending.id;
				}
			},
			customAccessTokenClaims: ({ referenceId }) => (referenceId ? { cid: referenceId } : {})
		}),
		cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
		sveltekitCookies(getRequestEvent) // must stay the last plugin
	]
});
