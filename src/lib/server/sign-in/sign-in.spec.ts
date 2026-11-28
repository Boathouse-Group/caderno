import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, instance, share } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import { accountRefusal } from '#lib/server/instance/signups.ts';
import {
	completeSetup,
	resetSetupCacheForTests,
	setPendingAdmin
} from '#lib/server/instance/setup.ts';
import { resolveProviderSecret } from '#lib/server/instance/provider-secret.ts';
import { TEAM_OWNER_EMAIL_DOMAIN, TEAM_OWNER_ID_PREFIX } from '#lib/server/teams/state.ts';
import { instanceSettingsSchema } from '#lib/schemas/instance.ts';
import { GOOGLE_ISSUER, providerRedirectUri } from '#lib/sign-in-provider.ts';
import { providerFromSettings } from './provider.ts';
import { EMAIL_UNVERIFIED, SIGNUP_CLOSED, signInErrorKind } from './errors.ts';
import { accountLinking, maySignIn } from './rules.ts';

describe('the sign-in provider from configuration', () => {
	it('is off until both the client id and the secret are set', () => {
		expect(providerFromSettings({})).toBeNull();
		expect(providerFromSettings({ clientId: 'id' })).toBeNull();
		expect(providerFromSettings({ clientSecret: 'secret' })).toBeNull();
		expect(providerFromSettings({ clientId: ' ', clientSecret: 'secret' })).toBeNull();
	});

	it('is Google without an issuer', () => {
		const google = providerFromSettings({ clientId: 'id', clientSecret: 'secret' });
		expect(google).toEqual({
			id: 'google',
			name: 'Google',
			issuer: GOOGLE_ISSUER,
			discoveryUrl: 'https://accounts.google.com/.well-known/openid-configuration',
			clientId: 'id',
			clientSecret: 'secret'
		});
		expect(
			providerFromSettings({ clientId: 'id', clientSecret: 's', issuer: `${GOOGLE_ISSUER}/` })?.id
		).toBe('google');
	});

	it('is any OpenID Connect provider with an issuer, named after its host by default', () => {
		const other = providerFromSettings({
			clientId: 'id',
			clientSecret: 'secret',
			issuer: 'https://id.example.com/realms/home/'
		});
		expect(other?.id).toBe('oidc');
		expect(other?.name).toBe('id.example.com');
		expect(other?.discoveryUrl).toBe(
			'https://id.example.com/realms/home/.well-known/openid-configuration'
		);
		expect(
			providerFromSettings({
				clientId: 'id',
				clientSecret: 'secret',
				issuer: 'https://id.example.com',
				name: ' Keycloak '
			})?.name
		).toBe('Keycloak');
	});

	it('gives the redirect URI to register at the public address', () => {
		expect(providerRedirectUri('https://notes.example.com/', 'google')).toBe(
			'https://notes.example.com/api/auth/callback/google'
		);
		expect(providerRedirectUri('http://localhost:5191', 'oidc')).toBe(
			'http://localhost:5191/api/auth/callback/oidc'
		);
	});
});

describe('the provider settings on the instance settings page', () => {
	const base = { appName: 'Notes', origin: 'https://n.example.com', signups: 'open', mail: 'log' };

	it('is off by default and needs a client id when on', () => {
		expect(instanceSettingsSchema.parse(base).signInProvider).toBe('off');
		expect(instanceSettingsSchema.safeParse({ ...base, signInProvider: 'google' }).success).toBe(
			false
		);
		expect(
			instanceSettingsSchema.safeParse({ ...base, signInProvider: 'google', oidcClientId: 'x' })
				.success
		).toBe(true);
	});

	it('needs an https issuer for another provider, or http on this machine', () => {
		const other = { ...base, signInProvider: 'oidc', oidcClientId: 'x' };
		for (const [issuer, ok] of [
			['https://id.example.com/realms/home', true],
			['http://127.0.0.1:5197', true],
			['http://id.example.com', false],
			['https://id.example.com/?x=1', false],
			['', false]
		] as const) {
			expect(
				instanceSettingsSchema.safeParse({ ...other, oidcIssuer: issuer }).success,
				issuer
			).toBe(ok);
		}
	});

	it('reuses the saved secret only for the same provider and client id', () => {
		const running = { issuer: GOOGLE_ISSUER, clientId: 'id', secret: 'saved' };
		const same = { issuer: `${GOOGLE_ISSUER}/`, clientId: 'id' };
		expect(resolveProviderSecret('', same, running)).toEqual({ secret: 'saved', missing: false });
		expect(resolveProviderSecret('typed', same, running).secret).toBe('typed');
		for (const changed of [
			{ ...same, issuer: 'https://evil.example.com' },
			{ ...same, clientId: 'other' }
		]) {
			expect(resolveProviderSecret('', changed, running)).toEqual({ secret: '', missing: true });
		}
		expect(resolveProviderSecret('', same, { ...running, secret: '' }).missing).toBe(true);
	});
});

describe('what the sign-in page says after a provider sign-in fails', () => {
	it('tells a closed instance from an unverified email from any other failure', () => {
		expect(signInErrorKind(null)).toBeNull();
		expect(signInErrorKind(SIGNUP_CLOSED)).toBe('closed');
		expect(signInErrorKind(EMAIL_UNVERIFIED)).toBe('unverified');
		expect(signInErrorKind('account_not_linked')).toBe('unverified');
		expect(signInErrorKind('invalid_code')).toBe('failed');
		expect(signInErrorKind('<script>')).toBe('failed');
	});
});

describe('linking a provider identity to an existing account', () => {
	it('needs a verified email on both sides and the same email, and trusts no provider', () => {
		expect(accountLinking).toEqual({
			enabled: true,
			trustedProviders: [],
			requireLocalEmailVerified: true,
			allowDifferentEmails: false,
			updateUserInfoOnLink: false
		});
	});

	it('never starts a session for the account of a team space', () => {
		expect(maySignIn(`${TEAM_OWNER_ID_PREFIX}${randomUUID()}`)).toBe(false);
		expect(maySignIn(randomUUID())).toBe(true);
	});
});

describe('new accounts made through the provider', () => {
	beforeEach(async () => {
		await db.delete(instance);
		resetSetupCacheForTests();
	});
	afterAll(() => setPlansConfigForTests(undefined));

	it('need a verified email, even with open sign-ups', async () => {
		setPlansConfigForTests(undefined);
		const email = `${randomUUID()}@example.test`;
		expect(await accountRefusal({ email, emailVerified: true })).toBeNull();
		expect(await accountRefusal({ email, emailVerified: false })).toBe('email_unverified');
		expect(await accountRefusal({ email })).toBe('email_unverified');
	});

	it('never use the address of a team space', async () => {
		setPlansConfigForTests(undefined);
		const email = `team-${randomUUID()}@${TEAM_OWNER_EMAIL_DOMAIN}`;
		expect(await accountRefusal({ email, emailVerified: true })).toBe('signup_closed');
	});

	it('wait for the setup: only the admin the wizard signs in', async () => {
		setPlansConfigForTests(null);
		const stranger = `${randomUUID()}@example.test`;
		expect(await accountRefusal({ email: stranger, emailVerified: true })).toBe('signup_closed');
		await setPendingAdmin('owner@example.test');
		expect(await accountRefusal({ email: 'owner@example.test', emailVerified: true })).toBeNull();
		expect(await accountRefusal({ email: stranger, emailVerified: true })).toBe('signup_closed');
	});

	it('follow invite-only on a self-hosted install', async () => {
		setPlansConfigForTests(null);
		await setPendingAdmin('admin@example.test');
		const adminId = await createUser('Admin');
		await completeSetup({ id: adminId, email: 'admin@example.test' });

		const guest = `${randomUUID()}@example.test`;
		expect(await accountRefusal({ email: guest, emailVerified: true })).toBe('signup_closed');
		const [f] = await db.insert(folder).values({ ownerId: adminId, path: 'Shared' }).returning();
		await db
			.insert(share)
			.values({ folderId: f.id, ownerId: adminId, granteeEmail: guest, access: 'read' });
		expect(await accountRefusal({ email: guest, emailVerified: true })).toBeNull();
		// An invitation does not stand in for the provider's proof of the email.
		expect(await accountRefusal({ email: guest, emailVerified: false })).toBe('email_unverified');
	});
});
