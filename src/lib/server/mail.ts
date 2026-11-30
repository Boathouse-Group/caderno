import nodemailer from 'nodemailer';
import {
	SMTP_HOST,
	SMTP_PORT,
	SMTP_SECURE,
	SMTP_USER,
	SMTP_PASS,
	MAIL_FROM,
	SUPPORT_EMAIL
} from '$app/env/private';
import { recordEmailFailure } from './emails/failures';
import { logger } from './logger';
import { smtpTransportOptions } from './smtp-transport';

/**
 * Without SMTP the app runs in personal-use mode: emails, sign-in links included, go to
 * the server log. Anyone who can read that log can sign in as anyone.
 */
export const logOnlyMail = !SMTP_HOST;

const transport = nodemailer.createTransport(
	smtpTransportOptions({
		host: SMTP_HOST,
		port: SMTP_PORT,
		secure: SMTP_SECURE,
		user: SMTP_USER,
		pass: SMTP_PASS
	})
);

export interface OutgoingMail {
	/** What the email is (`sign-in`, a flow id such as `A1`…), stored when the send fails. */
	kind: string;
	to: string;
	subject: string;
	text: string;
	html: string;
	/** Where replies go. SUPPORT_EMAIL by default, so a reply reaches people, not MAIL_FROM. */
	replyTo?: string;
	headers?: Record<string, string>;
}

export async function sendMail({ kind, replyTo, ...mail }: OutgoingMail): Promise<void> {
	if (logOnlyMail) {
		logger.warn(
			{ to: mail.to, subject: mail.subject, text: mail.text },
			'email not sent (no SMTP): written here instead'
		);
		return;
	}
	try {
		const info = await transport.sendMail({
			from: MAIL_FROM,
			replyTo: replyTo ?? SUPPORT_EMAIL,
			...mail
		});
		logger.info({ messageId: info.messageId, subject: mail.subject }, 'mail sent');
	} catch (err) {
		await recordEmailFailure(kind, err).catch((recordErr: unknown) =>
			logger.warn({ err: recordErr }, 'email failure not recorded')
		);
		throw err;
	}
}
