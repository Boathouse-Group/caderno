import { createHash, randomUUID } from 'node:crypto';
import { eq, like } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { createUser } from '../../../../tests/helpers/users';
import { failingMail, sentMails, stalledMail } from '../../../../tests/setup/mail';
import { logger } from '#lib/server/logger.ts';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { folder, instance, session, share, user, verification } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import { completeSetup, resetSetupCacheForTests, setPendingAdmin } from '../instance/setup.ts';
import { LINK_ONLY } from '../instance/sign-in-link.ts';
import {
	codeFailure,
	createSignInCode,
	hashSignInCode,
	signInCodeState,
	SIGN_IN_CODE_ATTEMPTS
} from './code.ts';

// Better Auth sets its cookies, and our sign-up hook reads its own, on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

let adminId: string;

/** A self-hosted install whose setup is done: sign-ups by invitation. */
beforeEach(async () => {
	await db.delete(instance);
	resetSetupCacheForTests();
	setPlansConfigForTests(null);
	await setPendingAdmin('admin@example.test');
	adminId = await createUser('Admin');
	await completeSetup({ id: adminId, email: 'admin@example.test' });
	sentMails.length = 0;
});
afterEach(() => vi.useRealTimers());
afterAll(() => setPlansConfigForTests(undefined));

async function emailOf(userId: string): Promise<string> {
	const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
	return row.email;
}

/** Asks for the sign-in email as the sign-in page does. */
async function requestEmail(email: string, metadata?: Record<string, unknown>) {
	await auth.api.signInMagicLink({
		body: { email, callbackURL: '/notes', ...(metadata ? { metadata } : {}) },
		headers: new Headers()
	});
}

/** Types a code: null when it signs in, else what the sign-in page says. */
async function typeCode(email: string, otp: string) {
	try {
		await auth.api.signInEmailOTP({ body: { email, otp }, headers: new Headers() });
		return null;
	} catch (err) {
		return codeFailure(err, email);
	}
}

function codeIn(text: string): string {
	const found = /^(\d{6})$/m.exec(text);
	if (!found) throw new Error('no code in the email');
	return found[1];
}

function otherCode(code: string): string {
	return code === '000000' ? '111111' : '000000';
}

function linkIn(text: string): string {
	return /https?:\/\/\S+magic-link\/verify\S+/.exec(text)![0];
}

/** Opens the link of an email, as a browser does. It answers with a redirect. */
async function openLink(text: string): Promise<void> {
	const token = new URL(linkIn(text)).searchParams.get('token')!;
	await auth.api
		.magicLinkVerify({ query: { token, callbackURL: '/notes' }, headers: new Headers() })
		.catch(() => undefined);
}

async function linkTokensOf(email: string) {
	const rows = await db
		.select({ identifier: verification.identifier, value: verification.value })
		.from(verification)
		.where(like(verification.identifier, 'magic-link:%'));
	return rows.filter((r) => (JSON.parse(r.value) as { email: string }).email === email);
}

describe('the sign-in email', () => {
	it('carries the code first and the link second, both for 10 minutes', async () => {
		const email = await emailOf(await createUser());
		await requestEmail(email);
		expect(sentMails).toHaveLength(1);
		const [mail] = sentMails;
		const code = codeIn(mail.text);
		const link = mail.text.indexOf(`${ORIGIN}/api/auth/magic-link/verify?token=`);
		expect(link).toBeGreaterThan(mail.text.indexOf(code));
		expect(mail.text).toContain('10 minutes');

		const [row] = await db
			.select({ expiresAt: verification.expiresAt })
			.from(verification)
			.where(eq(verification.identifier, `sign-in-otp-${email}`));
		const minutes = (row.expiresAt.getTime() - Date.now()) / 60_000;
		expect(minutes).toBeGreaterThan(9.9);
		expect(minutes).toBeLessThanOrEqual(10);
		const [token] = await linkTokensOf(email);
		expect(token).toBeDefined();
	});

	it('stores the code only as a keyed hash, not as the plain SHA-256 anyone could reverse', async () => {
		const email = await emailOf(await createUser());
		await requestEmail(email);
		const code = codeIn(sentMails[0].text);
		const [row] = await db
			.select({ value: verification.value })
			.from(verification)
			.where(eq(verification.identifier, `sign-in-otp-${email}`));
		const stored = row.value.slice(0, row.value.lastIndexOf(':'));
		expect(stored).not.toBe(code);
		// Better Auth's own "hashed" mode is a bare SHA-256 of the code in base64url.
		expect(stored).not.toBe(createHash('sha256').update(code).digest('base64url'));
		expect(stored).toBe(await hashSignInCode(code));
		// Every one of the million codes has a different keyed hash: the table alone says nothing.
		expect(await hashSignInCode(otherCode(code))).not.toBe(stored);
	});

	it('stores the link only as a hash, and the link still signs in', async () => {
		const email = await emailOf(await createUser());
		await requestEmail(email);
		const token = new URL(linkIn(sentMails[0].text)).searchParams.get('token')!;
		const [row] = await linkTokensOf(email);
		expect(row.identifier).not.toContain(token);

		await openLink(sentMails[0].text);
		const [owner] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
		expect(await db.select().from(session).where(eq(session.userId, owner.id))).toHaveLength(1);
	});

	it('has only the link when asked for so (the instance settings)', async () => {
		const email = await emailOf(await createUser());
		await requestEmail(email, LINK_ONLY);
		expect(sentMails).toHaveLength(1);
		expect(sentMails[0].text).not.toMatch(/^\d{6}$/m);
		expect(sentMails[0].text).toContain('/api/auth/magic-link/verify?token=');
		expect(await signInCodeState(email)).toBe('none');
	});

	it('is not sent to an address that may not sign up, which answers a typed code the same way', async () => {
		const stranger = `${randomUUID()}@example.test`;
		await requestEmail(stranger);
		expect(sentMails).toHaveLength(0);
		// A code exists all the same, so its tries look like anyone's.
		expect(await signInCodeState(stranger)).toBe('live');
		expect(await typeCode(stranger, '123456')).toBe('invalid');
	});
});

describe('a sign-in code', () => {
	it('signs in an existing account once', async () => {
		const id = await createUser();
		const email = await emailOf(id);
		await requestEmail(email);
		const code = codeIn(sentMails[0].text);
		expect(await typeCode(email, code)).toBeNull();
		expect(await typeCode(email, code)).toBe('invalid');
	});

	it('stops working 10 minutes after it was sent', async () => {
		const email = await emailOf(await createUser());
		await requestEmail(email);
		const code = codeIn(sentMails[0].text);
		vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 10 * 60_000 + 1_000 });
		expect(await typeCode(email, code)).toBe('invalid');
	});

	it('gives the same answer for a wrong code, an expired code and no code at all', async () => {
		const live = await emailOf(await createUser());
		await requestEmail(live);
		const wrong = await typeCode(live, otherCode(codeIn(sentMails[0].text)));

		const expired = await emailOf(await createUser());
		await requestEmail(expired);
		const expiredCode = codeIn(sentMails[1].text);
		await db
			.update(verification)
			.set({ expiresAt: new Date(Date.now() - 1_000) })
			.where(eq(verification.identifier, `sign-in-otp-${expired}`));
		const late = await typeCode(expired, expiredCode);

		const none = await typeCode(`${randomUUID()}@example.test`, '123456');

		expect([wrong, late, none]).toEqual(['invalid', 'invalid', 'invalid']);
	});

	it(`allows ${SIGN_IN_CODE_ATTEMPTS} tries, then only a new code signs in`, async () => {
		const email = await emailOf(await createUser());
		await requestEmail(email);
		const code = codeIn(sentMails[0].text);
		const wrong = otherCode(code);
		expect(await typeCode(email, wrong)).toBe('invalid');
		expect(await typeCode(email, wrong)).toBe('invalid');
		// The last try: the page says to ask for a new code at once.
		expect(await typeCode(email, wrong)).toBe('attempts');
		expect(await typeCode(email, code)).toMatch(/^(attempts|invalid)$/);

		await requestEmail(email);
		const fresh = codeIn(sentMails[1].text);
		expect(await typeCode(email, fresh)).toBeNull();
	});

	it('is replaced by a new one: the code before stops working', async () => {
		const email = await emailOf(await createUser());
		await requestEmail(email);
		await requestEmail(email);
		const [first, second] = sentMails.map((m) => codeIn(m.text));
		if (first !== second) expect(await typeCode(email, first)).toBe('invalid');
		expect(await typeCode(email, second)).toBeNull();
	});

	it('ends the links of its address when it signs in', async () => {
		const email = await emailOf(await createUser());
		await requestEmail(email);
		expect(await linkTokensOf(email)).toHaveLength(1);
		expect(await typeCode(email, codeIn(sentMails[0].text))).toBeNull();
		expect(await linkTokensOf(email)).toHaveLength(0);
	});

	it('survives the link being opened, as by a mail scanner that follows links', async () => {
		const email = await emailOf(await createUser());
		await requestEmail(email);
		await openLink(sentMails[0].text);
		expect(await signInCodeState(email)).toBe('live');
		expect(await typeCode(email, codeIn(sentMails[0].text))).toBeNull();
	});
});

describe('a new account through a code', () => {
	it('passes the same rule as the link: closed sign-ups stay closed', async () => {
		const stranger = `${randomUUID()}@example.test`;
		const code = await createSignInCode(stranger);
		expect(await typeCode(stranger, code)).toBe('closed');
		expect(await db.select().from(user).where(eq(user.email, stranger))).toHaveLength(0);
	});

	it('is made for an invited address', async () => {
		const guest = `${randomUUID()}@example.test`;
		const [f] = await db.insert(folder).values({ ownerId: adminId, path: 'Shared' }).returning();
		await db
			.insert(share)
			.values({ folderId: f.id, ownerId: adminId, granteeEmail: guest, access: 'read' });
		await requestEmail(guest);
		expect(sentMails).toHaveLength(1);
		expect(await typeCode(guest, codeIn(sentMails[0].text))).toBeNull();
		const [created] = await db.select().from(user).where(eq(user.email, guest));
		expect(created.emailVerified).toBe(true);
	});
});

describe("the email OTP plugin's own routes", () => {
	it('are closed over HTTP: nothing sends or checks a code but the sign-in page', async () => {
		for (const path of ['/email-otp/send-verification-otp', '/sign-in/email-otp']) {
			const res = await auth.handler(
				new Request(`${ORIGIN}/api/auth${path}`, {
					method: 'POST',
					headers: { 'content-type': 'application/json', origin: ORIGIN },
					body: JSON.stringify({ email: 'admin@example.test', type: 'sign-in', otp: '123456' })
				})
			);
			expect(res.status, path).toBe(404);
		}
		expect(sentMails).toHaveLength(0);
	});
});

describe("the magic-link plugin's send route", () => {
	function post(email: string) {
		return auth.handler(
			new Request(`${ORIGIN}/api/auth/sign-in/magic-link`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', origin: ORIGIN },
				body: JSON.stringify({ email, callbackURL: '/notes' })
			})
		);
	}

	it('is closed over HTTP: a direct post sends no email and replaces no code', async () => {
		const email = await emailOf(await createUser());
		const code = await createSignInCode(email);
		expect((await post(email)).status).toBe(404);
		expect(sentMails).toHaveLength(0);
		expect(await typeCode(email, code)).toBeNull();
	});

	it('leaves the check of a link open, which the emails point to', async () => {
		const res = await auth.handler(
			new Request(`${ORIGIN}/api/auth/magic-link/verify?token=nothing&callbackURL=/notes`)
		);
		expect(res.status).toBe(302);
	});
});

describe('asking for the sign-in email', () => {
	it('answers the same, at once, whether or not the address may sign in or the email can go out', async () => {
		const known = await emailOf(await createUser());
		const unreachable = await emailOf(await createUser());
		const silent = await emailOf(await createUser());
		const stranger = `${randomUUID()}@example.test`;
		failingMail.add(unreachable);
		stalledMail.add(silent);
		const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		try {
			const answers = [];
			for (const email of [known, unreachable, silent, stranger]) {
				answers.push(
					await auth.api.signInMagicLink({
						body: { email, callbackURL: '/notes' },
						headers: new Headers()
					})
				);
			}
			expect(new Set(answers.map((a) => JSON.stringify(a))).size).toBe(1);
			// Only the first was sent, and the failure of the second was logged, not shown.
			expect(sentMails.map((m) => m.to)).toEqual([known]);
			await vi.waitFor(() => expect(error).toHaveBeenCalledTimes(1));
		} finally {
			failingMail.delete(unreachable);
			stalledMail.delete(silent);
			error.mockRestore();
		}
	});
});
