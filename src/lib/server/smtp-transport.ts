import type SMTPTransport from 'nodemailer/lib/smtp-transport';

export interface SmtpSettings {
	host: string | undefined;
	port: number;
	/** `true` for implicit TLS (port 465); otherwise STARTTLS is negotiated. */
	secure: boolean;
	user?: string | undefined;
	pass?: string | undefined;
}

/**
 * The nodemailer options for an SMTP server. Credentials never travel over an unencrypted
 * connection: with a user and without implicit TLS the transport requires STARTTLS, so a
 * server that does not offer it (or an attacker who strips the offer) fails the send instead
 * of downgrading it. Without a user (a local mail catcher, a relay on localhost) nothing
 * changes: STARTTLS is used when offered.
 */
export function smtpTransportOptions(settings: SmtpSettings): SMTPTransport.Options {
	const { host, port, secure, user, pass } = settings;
	return {
		host,
		port,
		secure,
		...(user ? { auth: { user, pass: pass ?? '' }, ...(secure ? {} : { requireTLS: true }) } : {})
	};
}
