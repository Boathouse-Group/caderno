import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { emailFailure, emailLog, passkey } from '#lib/server/db/schema.ts';
import { emailPreferences } from '#lib/server/emails/engine.ts';
import { notifyPasskeyAdded } from './passkey-email';

// The real sendMail, with a transport the mail server refuses.
vi.unmock('#lib/server/mail.ts');
vi.mock('nodemailer', () => ({
	default: {
		createTransport: () => ({
			sendMail: () =>
				Promise.reject(Object.assign(new Error('mailbox refused'), { responseCode: 550 }))
		})
	}
}));

let userId: string;

beforeEach(async () => {
	userId = await createUser('Passkey failure');
	await emailPreferences(userId, { locale: 'en', marketing: false });
});

describe('a failed send of the passkey email', () => {
	it('records an email failure of kind P1, frees the key and keeps the passkey', async () => {
		const [row] = await db
			.insert(passkey)
			.values({
				id: crypto.randomUUID(),
				name: 'Phone',
				userId,
				publicKey: 'key',
				credentialID: crypto.randomUUID(),
				counter: 0,
				deviceType: 'singleDevice',
				backedUp: false,
				transports: 'internal',
				createdAt: new Date()
			})
			.returning();
		const before = await db.select().from(emailFailure).where(eq(emailFailure.kind, 'P1'));

		expect(await notifyPasskeyAdded(row)).toBe(false);

		const after = await db.select().from(emailFailure).where(eq(emailFailure.kind, 'P1'));
		const added = after.filter((r) => !before.some((b) => b.id === r.id));
		expect(added).toHaveLength(1);
		expect(added[0]).toMatchObject({ kind: 'P1', smtpCode: 550 });
		expect(await db.select().from(passkey).where(eq(passkey.id, row.id))).toHaveLength(1);
		expect(
			await db
				.select()
				.from(emailLog)
				.where(eq(emailLog.key, `P1:${row.id}`))
		).toHaveLength(0);
	});
});
