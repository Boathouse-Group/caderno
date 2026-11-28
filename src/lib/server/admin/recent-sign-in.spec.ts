import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { sentMails } from '../../../../tests/setup/mail';
import { db } from '#lib/server/db/index.ts';
import { session, user } from '#lib/server/db/schema.ts';
import { SIGN_IN_CODE_ATTEMPTS } from '#lib/server/sign-in/code.ts';
import { confirmRecentSignInCode, sendRecentSignInCode } from './recent-sign-in';

// Better Auth sets the new session's cookie on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

let admin: { id: string; email: string };
/** A client address of its own per test, so no test meets another's limits. */
let ip: string;

beforeEach(async () => {
	const id = await createUser('Admin');
	const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
	admin = { id, email: row.email };
	ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`;
	sentMails.length = 0;
});

async function sendAndRead(): Promise<string> {
	expect(await sendRecentSignInCode(admin, ip, 'en')).toBe('sent');
	const mail = sentMails.at(-1)!;
	expect(mail.to).toBe(admin.email);
	return mail.text.match(/\b\d{6}\b/)![0];
}

const sessions = async () =>
	(await db.select().from(session).where(eq(session.userId, admin.id))).length;

describe("the Admin tab's recent sign-in", () => {
	it('sends a code with no link, and the right code is a new sign-in, once', async () => {
		const code = await sendAndRead();
		const mail = sentMails.at(-1)!;
		expect(mail.text).not.toMatch(/https?:\/\//);
		expect(mail.subject).toContain('confirm it is you');

		expect(await confirmRecentSignInCode(admin, code, ip, new Headers())).toBe('confirmed');
		expect(await sessions()).toBe(1);
		// A code works once.
		expect(await confirmRecentSignInCode(admin, code, ip, new Headers())).toBe('invalid');
	});

	it('names the tab the code is typed in', async () => {
		await sendAndRead();
		expect(sentMails.at(-1)!.text).toContain('in the Admin tab');
		expect(await sendRecentSignInCode(admin, ip, 'en', 'connections')).toBe('sent');
		expect(sentMails.at(-1)!.text).toContain('in the Assistants and tokens tab');
		expect(sentMails.at(-1)!.text).not.toMatch(/https?:\/\//);
	});

	it('answers a wrong code as the sign-in page does, and ends the code after its tries', async () => {
		const code = await sendAndRead();
		const wrong = code === '000000' ? '111111' : '000000';
		const answers = [];
		for (let i = 0; i < SIGN_IN_CODE_ATTEMPTS; i++) {
			answers.push(await confirmRecentSignInCode(admin, wrong, ip, new Headers()));
		}
		expect(answers.slice(0, -1).every((a) => a === 'invalid')).toBe(true);
		expect(answers.at(-1)).toBe('attempts');
		// The right code no longer works: only a new one does.
		expect(await confirmRecentSignInCode(admin, code, ip, new Headers())).not.toBe('confirmed');
		expect(await sessions()).toBe(0);

		const fresh = await sendAndRead();
		expect(await confirmRecentSignInCode(admin, fresh, ip, new Headers())).toBe('confirmed');
	});

	it('keeps to the sign-in limits for sending', async () => {
		const answers = [];
		for (let i = 0; i < 7; i++) answers.push(await sendRecentSignInCode(admin, ip, 'pt-pt'));
		expect(answers).toContain('limited');
		expect(sentMails.length).toBeLessThan(7);
		expect(sentMails[0].subject).toContain('confirmares');
	});

	it('never signs in another address', async () => {
		const code = await sendAndRead();
		const other = { email: `${randomUUID()}@example.test` };
		expect(await confirmRecentSignInCode(other, code, ip, new Headers())).toBe('invalid');
	});
});
