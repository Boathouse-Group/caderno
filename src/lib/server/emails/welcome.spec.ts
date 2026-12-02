import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failingMail, sentMails, stalledMail } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { auth } from '#lib/server/auth.ts';
import { db } from '#lib/server/db/index.ts';
import { emailLog, instance, user, userMilestone } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import { instanceState } from '#lib/server/instance/setup.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import { createSignInCode } from '#lib/server/sign-in/code.ts';
import { runEmailTick, runEmailTickLocked } from './engine';

// Better Auth sets its cookies, and our sign-up hook reads its own, on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

// The notes of earlier test files are not this file's: the tick's fill of their plain text and
// page metadata, which can parse for up to 10 s, has nothing to do here.
vi.mock('#lib/server/notes/reparse.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/notes/reparse.ts')>()),
	fillStoredValues: () => Promise.resolve({ filled: 0, cut: 0, done: true })
}));

const WELCOME = /^(Your notebook is ready|O teu caderno está pronto)$/;

beforeEach(async () => {
	setPlansConfigForTests(undefined);
	await instanceState();
	await db.update(instance).set({ signups: 'open' });
	sentMails.length = 0;
});
afterEach(() => {
	failingMail.clear();
	stalledMail.clear();
	vi.restoreAllMocks();
});

/** A new account by the code in its sign-in email, as the sign-in page does. */
async function signUp(email = `${randomUUID()}@example.test`) {
	const otp = await createSignInCode(email);
	const res = await auth.api.signInEmailOTP({ body: { email, otp }, headers: new Headers() });
	return { email, userId: res.user.id };
}

const welcomesTo = (email: string) =>
	sentMails.filter((m) => m.to === email && WELCOME.test(m.subject));

async function welcomeLogged(userId: string): Promise<number> {
	const rows = await db
		.select()
		.from(emailLog)
		.where(and(eq(emailLog.userId, userId), eq(emailLog.key, 'A1')));
	return rows.length;
}

describe('the welcome email (A1)', () => {
	it('is not sent in the sign-up request, and the next tick sends it once', async () => {
		const { email, userId } = await signUp();
		expect(welcomesTo(email)).toHaveLength(0);
		const [milestone] = await db
			.select()
			.from(userMilestone)
			.where(eq(userMilestone.userId, userId));
		expect(milestone.welcomeDueAt).toBeInstanceOf(Date);

		// The tick reads only the database, so a restart between the sign-up and the tick changes nothing.
		await runEmailTick();
		expect(welcomesTo(email)).toHaveLength(1);
		expect(sentMails.find((m) => m.to === email)?.text).not.toContain('/email/unsubscribe/');
		await runEmailTick();
		expect(welcomesTo(email)).toHaveLength(1);
		expect(await welcomeLogged(userId)).toBe(1);
	});

	it('goes once when two ticks run at the same time, with or without the lock', async () => {
		const locked = await signUp();
		await Promise.all([runEmailTickLocked(), runEmailTickLocked(), runEmailTickLocked()]);
		expect(welcomesTo(locked.email)).toHaveLength(1);

		const unlocked = await signUp();
		await Promise.all([runEmailTick(), runEmailTick(), runEmailTick()]);
		expect(welcomesTo(unlocked.email)).toHaveLength(1);
		expect(await welcomeLogged(unlocked.userId)).toBe(1);
	});

	it('never holds up the sign-up when the SMTP server does not answer', async () => {
		const email = `${randomUUID()}@example.test`;
		stalledMail.add(email);
		const outcome = await Promise.race([
			signUp(email).then(() => 'signed up'),
			new Promise((resolve) => setTimeout(resolve, 5000, 'still waiting'))
		]);
		expect(outcome).toBe('signed up');
	});

	it('is tried again by the next tick after the SMTP server refused it, and the sign-up is unaffected', async () => {
		vi.spyOn(logger, 'error').mockImplementation(() => undefined);
		const email = `${randomUUID()}@example.test`;
		failingMail.add(email);
		const { userId } = await signUp(email);
		expect(await db.select().from(user).where(eq(user.id, userId))).toHaveLength(1);

		await runEmailTick();
		expect(welcomesTo(email)).toHaveLength(0);
		// The failed send frees its key, as for every lifecycle email.
		expect(await welcomeLogged(userId)).toBe(0);
		expect(logger.error).toHaveBeenCalledWith(
			expect.objectContaining({ id: 'A1', userId }),
			'lifecycle email failed'
		);

		failingMail.delete(email);
		await runEmailTick();
		expect(welcomesTo(email)).toHaveLength(1);
		await runEmailTick();
		expect(welcomesTo(email)).toHaveLength(1);
	});

	it('is not sent by the tick to an account from before, which the sign-up did not mark', async () => {
		const userId = await createUser();
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, userId));
		await db.insert(userMilestone).values({ userId, firstSignInAt: new Date() });
		await runEmailTick();
		expect(welcomesTo(email)).toHaveLength(0);
		expect(await welcomeLogged(userId)).toBe(0);
	});
});
