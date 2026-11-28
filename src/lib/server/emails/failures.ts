import { desc, lt } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { emailFailure } from '#lib/server/db/schema.ts';

/** How long a send failure is kept: the Admin tab shows recent ones, and the tick deletes the rest. */
export const EMAIL_FAILURE_RETENTION_DAYS = 30;

/** How many failures the Admin tab shows. */
export const EMAIL_FAILURES_SHOWN = 20;

export interface FailureCode {
	/** The SMTP server's reply code (550, 421…), when it answered. */
	smtpCode: number | null;
	/** Nodemailer's error code (EAUTH, ECONNECTION…), else the error's class name. */
	errorClass: string;
}

/** What a failure is stored as. Never the error's message, which can hold the address. */
export function failureCode(err: unknown): FailureCode {
	const e = (err ?? {}) as { responseCode?: unknown; code?: unknown; name?: unknown };
	const smtpCode =
		typeof e.responseCode === 'number' && Number.isInteger(e.responseCode) ? e.responseCode : null;
	const code = typeof e.code === 'string' && /^[A-Z_]{2,40}$/.test(e.code) ? e.code : null;
	const name = typeof e.name === 'string' && /^\w{1,60}$/.test(e.name) ? e.name : null;
	return { smtpCode, errorClass: code ?? name ?? 'Error' };
}

/** Records one email the SMTP server did not take. */
export async function recordEmailFailure(kind: string, err: unknown): Promise<void> {
	const { smtpCode, errorClass } = failureCode(err);
	await db.insert(emailFailure).values({ kind: kind.slice(0, 40), smtpCode, errorClass });
}

export async function recentEmailFailures(limit = EMAIL_FAILURES_SHOWN) {
	return db
		.select({
			id: emailFailure.id,
			at: emailFailure.at,
			kind: emailFailure.kind,
			smtpCode: emailFailure.smtpCode,
			errorClass: emailFailure.errorClass
		})
		.from(emailFailure)
		.orderBy(desc(emailFailure.at))
		.limit(limit);
}

/** The retention step's condition: failures older than the retention window. */
export function expiredEmailFailures(now = new Date()) {
	return lt(emailFailure.at, new Date(now.getTime() - EMAIL_FAILURE_RETENTION_DAYS * 86_400_000));
}
