import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { emailFailure } from '#lib/server/db/schema.ts';
import { failureCode, recentEmailFailures, recordEmailFailure } from './failures';

describe('email send failures', () => {
	it('keeps the SMTP code and the error class, never the message', async () => {
		const refused = Object.assign(new Error('550 5.1.1 <ana@example.test>: user unknown'), {
			code: 'EENVELOPE',
			responseCode: 550
		});
		expect(failureCode(refused)).toEqual({ smtpCode: 550, errorClass: 'EENVELOPE' });
		expect(failureCode(new TypeError('boom'))).toEqual({ smtpCode: null, errorClass: 'TypeError' });
		// A code that is not one of nodemailer's falls back to the class.
		expect(failureCode(Object.assign(new Error('x'), { code: 'ana@example.test' }))).toEqual({
			smtpCode: null,
			errorClass: 'Error'
		});
		expect(failureCode(undefined)).toEqual({ smtpCode: null, errorClass: 'Error' });

		await recordEmailFailure('sign-in', refused);
		const [row] = await recentEmailFailures(1);
		expect(row).toMatchObject({ kind: 'sign-in', smtpCode: 550, errorClass: 'EENVELOPE' });
		const [stored] = await db.select().from(emailFailure).where(eq(emailFailure.id, row.id));
		expect(JSON.stringify(stored)).not.toContain('ana@example.test');
	});
});
