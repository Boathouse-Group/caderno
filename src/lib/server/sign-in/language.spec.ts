import { eq } from 'drizzle-orm';
import { expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { cookieName } from '#lib/paraglide/runtime.js';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { emailPreference, user } from '#lib/server/db/schema.ts';
import { createSignInCode } from './code.ts';

// The request of the sign-in, with the language cookie the switch set before it.
const request = vi.hoisted((): { cookies: Record<string, string> } => ({ cookies: {} }));
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: {
			get: (name: string) => request.cookies[name],
			set: () => undefined,
			delete: () => undefined
		}
	})
}));

async function storedLocale(userId: string) {
	const [row] = await db
		.select({ locale: emailPreference.locale })
		.from(emailPreference)
		.where(eq(emailPreference.userId, userId));
	return row?.locale;
}

async function signIn(userId: string): Promise<void> {
	const [{ email }] = await db.select({ email: user.email }).from(user).where(eq(user.id, userId));
	const otp = await createSignInCode(email);
	await auth.api.signInEmailOTP({ body: { email, otp }, headers: new Headers() });
}

it('stores the language of the cookie as the language of the emails at sign-in', async () => {
	const userId = await createUser();
	request.cookies = { [cookieName]: 'en' };
	await signIn(userId);
	expect(await storedLocale(userId)).toBe('en');

	request.cookies = { [cookieName]: 'pt-pt' };
	await signIn(userId);
	expect(await storedLocale(userId)).toBe('pt-pt');

	// No cookie, or one that names no language of ours: the stored language stays.
	for (const cookies of [{}, { [cookieName]: 'xx' }]) {
		request.cookies = cookies;
		await signIn(userId);
		expect(await storedLocale(userId)).toBe('pt-pt');
	}
});
