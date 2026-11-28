import nodemailer from 'nodemailer';
import {
	SMTP_HOST,
	SMTP_PORT,
	SMTP_SECURE,
	SMTP_USER,
	SMTP_PASS,
	MAIL_FROM
} from '$app/env/private';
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
	to: string;
	subject: string;
	text: string;
	html: string;
	headers?: Record<string, string>;
}

export async function sendMail(mail: OutgoingMail): Promise<void> {
	if (logOnlyMail) {
		logger.warn(
			{ to: mail.to, subject: mail.subject, text: mail.text },
			'email not sent (no SMTP): written here instead'
		);
		return;
	}
	const info = await transport.sendMail({ from: MAIL_FROM, ...mail });
	logger.info({ messageId: info.messageId, subject: mail.subject }, 'mail sent');
}
