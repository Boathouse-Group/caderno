import { vi } from 'vitest';

/** Emails sent during a unit test run: no test talks to a real SMTP server. */
export const sentMails: { to: string; subject: string; text: string; headers?: unknown }[] = [];

/** Addresses whose send fails, as an SMTP server refusing them would. */
export const failingMail = new Set<string>();

vi.mock('#lib/server/mail.ts', () => ({
	sendMail: (mail: (typeof sentMails)[number]) => {
		if (failingMail.has(mail.to)) return Promise.reject(new Error('mailbox refused'));
		sentMails.push(mail);
		return Promise.resolve();
	}
}));
