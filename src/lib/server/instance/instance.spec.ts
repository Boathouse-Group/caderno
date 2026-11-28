import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, instance, share } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import {
	allowListMatches,
	instanceSettingsSchema,
	parseAllowList,
	validAllowEntry,
	validPublicAddress
} from '#lib/schemas/instance.ts';
import {
	completeSetup,
	isInstanceAdmin,
	resetSetupCacheForTests,
	setPendingAdmin,
	setupCode,
	setupCodeMatches,
	setupRequired
} from './setup.ts';
import { addressAccepted, browserOrigin, isSameOrigin } from './browser-origin.ts';
import { resolveSmtpPassword } from './smtp-password.ts';
import { captureSignInLink } from './sign-in-link.ts';
import { mayCreateAccount, maySendSignInLink, signupMode, signupNotice } from './signups.ts';

describe('the sign-in page notice for people without an account', () => {
	it('says the hosted service opens soon, and a self-hosted install that accounts are by invitation', () => {
		expect(signupNotice('invite-only', true)).toBe('opening-soon');
		expect(signupNotice('invite-only', false)).toBe('by-invitation');
		expect(signupNotice('open', true)).toBeNull();
		expect(signupNotice('open', false)).toBeNull();
	});

	it('follows the plans in use and SIGNUPS when nothing is given', () => {
		setPlansConfigForTests(null);
		expect(signupNotice()).toBe(signupMode() === 'invite-only' ? 'by-invitation' : null);
		setPlansConfigForTests(undefined);
		expect(signupNotice()).toBe(signupMode() === 'invite-only' ? 'opening-soon' : null);
	});
});

describe('instance settings schema', () => {
	it('parses and matches the sign-up allow list', () => {
		const list = parseAllowList(' Ana@Example.com,@example.org\n bob@example.net ');
		expect(list).toEqual(['ana@example.com', '@example.org', 'bob@example.net']);
		expect(allowListMatches(list, 'ANA@example.com')).toBe(true);
		expect(allowListMatches(list, 'zoe@example.org')).toBe(true);
		expect(allowListMatches(list, 'zoe@sub.example.org')).toBe(false);
		expect(allowListMatches(list, 'zoe@example.com')).toBe(false);
		expect(validAllowEntry('@example.org')).toBe(true);
		expect(validAllowEntry('example.org')).toBe(false);
	});

	it('accepts a public address only as an https origin, or http on this machine', () => {
		expect(validPublicAddress('https://notes.example.com')).toBe(true);
		expect(validPublicAddress('https://10.0.0.5:8443/')).toBe(true);
		expect(validPublicAddress('http://localhost:3000')).toBe(true);
		expect(validPublicAddress('http://127.0.0.1:3917')).toBe(true);
		// Better Auth refuses an http MCP resource anywhere else, and the app would not start.
		expect(validPublicAddress('http://10.0.0.5:3000/')).toBe(false);
		expect(validPublicAddress('http://notes.example.com')).toBe(false);
		expect(validPublicAddress('https://notes.example.com/app')).toBe(false);
		expect(validPublicAddress('ftp://notes.example.com')).toBe(false);
		expect(validPublicAddress('notes.example.com')).toBe(false);
	});

	it('lets the instance admin choose who creates teams, the admin alone by default', () => {
		const base = {
			appName: 'Notes',
			origin: 'https://n.example.com',
			signups: 'open',
			mail: 'log'
		};
		expect(instanceSettingsSchema.parse(base).teamCreation).toBe('admin');
		for (const teamCreation of ['admin', 'everyone', 'off']) {
			expect(instanceSettingsSchema.parse({ ...base, teamCreation }).teamCreation).toBe(
				teamCreation
			);
		}
		expect(instanceSettingsSchema.safeParse({ ...base, teamCreation: 'all' }).success).toBe(false);
	});

	it('requires a host and a sender only for SMTP', () => {
		const base = { appName: 'Notes', origin: 'https://n.example.com', signups: 'open' };
		expect(instanceSettingsSchema.safeParse({ ...base, mail: 'log' }).success).toBe(true);
		const smtp = instanceSettingsSchema.safeParse({ ...base, mail: 'smtp' });
		expect(smtp.success).toBe(false);
		expect(smtp.error?.issues.map((i) => i.path[0]).sort()).toEqual(['mailFrom', 'smtpHost']);
	});
});

function post(path: string, headers: Record<string, string>) {
	return {
		request: new Request('http://127.0.0.1:3000' + path, { method: 'POST', headers }),
		url: new URL(path, 'http://localhost:3000')
	};
}

describe('form origin check', () => {
	it('accepts the configured origin anywhere and a cross-site post nowhere', () => {
		const ok = post('/notes', { origin: 'http://localhost:3000' });
		expect(isSameOrigin(ok.request, ok.url)).toBe(true);
		const evil = post('/notes', { origin: 'https://evil.example', host: 'localhost:3000' });
		expect(isSameOrigin(evil.request, evil.url)).toBe(false);
		const none = post('/notes', {});
		expect(isSameOrigin(none.request, none.url)).toBe(false);
	});

	it('on setup paths accepts the address the browser used, also behind a proxy that rewrites Host', () => {
		const direct = post('/setup?/settings', {
			origin: 'http://192.168.1.5:3000',
			host: '192.168.1.5:3000'
		});
		expect(isSameOrigin(direct.request, direct.url)).toBe(true);
		// nginx's default proxy_pass sends Host: 127.0.0.1:3000 and X-Forwarded-Host when configured.
		const proxied = post('/setup', {
			origin: 'https://notes.example.com',
			host: '127.0.0.1:3000',
			'x-forwarded-host': 'notes.example.com',
			'x-forwarded-proto': 'https'
		});
		expect(isSameOrigin(proxied.request, proxied.url)).toBe(true);
		expect(browserOrigin(proxied.request, proxied.url)).toBe('https://notes.example.com');
		const chained = post('/setup', {
			origin: 'https://notes.example.com',
			'x-forwarded-host': 'notes.example.com, proxy.internal'
		});
		expect(isSameOrigin(chained.request, chained.url)).toBe(true);
		const other = post('/setup', {
			origin: 'https://evil.example',
			host: '127.0.0.1:3000',
			'x-forwarded-host': 'notes.example.com'
		});
		expect(isSameOrigin(other.request, other.url)).toBe(false);
		// Outside the wizard only the configured origin counts.
		const settings = post('/settings/instance', {
			origin: 'https://notes.example.com',
			'x-forwarded-host': 'notes.example.com'
		});
		expect(isSameOrigin(settings.request, settings.url)).toBe(false);
	});
});

describe('public address proof', () => {
	it('accepts a changed address only with the boot id read from that address', () => {
		const running = 'https://notes.example.com';
		expect(addressAccepted('https://notes.example.com', running, '', 'boot-1')).toBe(true);
		expect(addressAccepted('https://typo.example.com', running, '', 'boot-1')).toBe(false);
		expect(addressAccepted('https://typo.example.com', running, 'boot-0', 'boot-1')).toBe(false);
		expect(addressAccepted('https://new.example.com', running, 'boot-1', 'boot-1')).toBe(true);
	});
});

describe('saved SMTP password', () => {
	const running = { host: 'smtp.example.com', port: 587, user: 'mailer', password: 'secret' };
	const same = { host: 'SMTP.example.com ', port: 587, user: 'mailer' };

	it('is kept while the server, port and user stay the same', () => {
		expect(resolveSmtpPassword('', same, running)).toEqual({ password: 'secret', missing: false });
	});

	it('is never reused for another server, port or user', () => {
		for (const changed of [
			{ ...same, host: 'smtp.other.example' },
			{ ...same, port: 25 },
			{ ...same, user: 'someone-else' }
		]) {
			expect(resolveSmtpPassword('', changed, running)).toEqual({ password: '', missing: true });
		}
	});

	it('uses a typed password, and needs none without a user or without a saved one', () => {
		expect(resolveSmtpPassword('new', { ...same, host: 'other' }, running)).toEqual({
			password: 'new',
			missing: false
		});
		expect(resolveSmtpPassword('', { ...same, host: 'other', user: '' }, running).missing).toBe(
			false
		);
		expect(
			resolveSmtpPassword('', { ...same, host: 'other' }, { ...running, password: '' }).missing
		).toBe(false);
	});
});

describe('first-run setup', () => {
	beforeEach(async () => {
		await db.delete(instance);
		resetSetupCacheForTests();
		// A self-hosted install: no plans.
		setPlansConfigForTests(null);
	});
	afterAll(() => setPlansConfigForTests(undefined));

	it('never runs on the hosted service', async () => {
		setPlansConfigForTests(undefined);
		expect(await setupRequired()).toBe(false);
		expect(signupMode()).toBe('open');
	});

	it('accepts the setup code however it is typed, and nothing else', async () => {
		expect(await setupRequired()).toBe(true);
		const code = await setupCode();
		expect(code).toMatch(/^[0-9a-f]{4}(-[0-9a-f]{4}){3}$/);
		expect(await setupCode()).toBe(code);
		expect(await setupCodeMatches(code)).toBe(true);
		expect(await setupCodeMatches(` ${code.toUpperCase().replaceAll('-', '')} `)).toBe(true);
		expect(await setupCodeMatches('0000-0000-0000-0000')).toBe(false);
		expect(await setupCodeMatches('')).toBe(false);
		expect(await setupCodeMatches(undefined)).toBe(false);
	});

	it('creates no account during setup except the admin the wizard signs in', async () => {
		expect(await mayCreateAccount('stranger@example.test')).toBe(false);
		expect(await maySendSignInLink('stranger@example.test')).toBe(false);
		await setPendingAdmin('Owner@Example.test');
		expect(await mayCreateAccount('owner@example.test')).toBe(true);
		expect(await mayCreateAccount('stranger@example.test')).toBe(false);
	});

	it('makes only the pending admin the admin, once, and then ends the setup', async () => {
		await setupCode();
		await setPendingAdmin('owner@example.test');
		const strangerId = await createUser('Stranger');
		expect(await completeSetup({ id: strangerId, email: 'stranger@example.test' })).toBe(false);
		expect(await setupRequired()).toBe(true);

		const ownerId = await createUser('Owner');
		expect(await completeSetup({ id: ownerId, email: 'OWNER@example.test' })).toBe(true);
		expect(await completeSetup({ id: ownerId, email: 'owner@example.test' })).toBe(false);
		expect(await setupRequired()).toBe(false);
		expect(await isInstanceAdmin(ownerId)).toBe(true);
		expect(await isInstanceAdmin(strangerId)).toBe(false);
		// The code dies with the setup.
		resetSetupCacheForTests();
		expect(await setupCodeMatches('anything')).toBe(false);
	});

	it('after setup, invite-only lets in people a member shared a folder with', async () => {
		await setPendingAdmin('admin@example.test');
		const adminId = await createUser('Admin');
		await completeSetup({ id: adminId, email: 'admin@example.test' });
		expect(signupMode()).toBe('invite-only');

		const guest = `${randomUUID()}@example.test`;
		expect(await mayCreateAccount(guest)).toBe(false);
		const [f] = await db.insert(folder).values({ ownerId: adminId, path: 'Shared' }).returning();
		await db
			.insert(share)
			.values({ folderId: f.id, ownerId: adminId, granteeEmail: guest, access: 'read' });
		expect(await setupRequired()).toBe(false);
		expect(await mayCreateAccount(guest)).toBe(true);
		expect(await mayCreateAccount(guest.toUpperCase())).toBe(true);
		expect(await maySendSignInLink(guest)).toBe(true);
	});
});

describe('captureSignInLink', () => {
	it('ignores links nobody asked to capture', () => {
		expect(captureSignInLink(undefined, 'https://x')).toBe(false);
		expect(captureSignInLink({ capture: randomUUID() }, 'https://x')).toBe(false);
		expect(captureSignInLink({ capture: 42 }, 'https://x')).toBe(false);
	});
});
