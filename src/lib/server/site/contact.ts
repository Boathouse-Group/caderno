import { CONTACT_EMAIL } from '$app/env/private';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { logger } from '#lib/server/logger.ts';
import { sendMail } from '#lib/server/mail.ts';
import type { ContactInput } from '#lib/schemas/contact.ts';

/** The companies page shows its form only when there is somewhere to send it. */
export function contactEnabled(): boolean {
	return Boolean(CONTACT_EMAIL);
}

function escapeHtml(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim();

/** Sends a message from the companies page to the team. Replies go to the sender. */
export async function sendContactMessage(input: ContactInput, locale: string): Promise<void> {
	if (!CONTACT_EMAIL) throw new Error('CONTACT_EMAIL is not set');
	if (input.website) {
		logger.warn('contact form: honeypot filled, message dropped');
		return;
	}
	const fields: [string, string][] = [
		['Name', oneLine(input.name)],
		['Email', input.email],
		['Company', oneLine(input.company)],
		['Language', locale]
	];
	const text = `${fields.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${input.message}`;
	const html =
		fields.map(([k, v]) => `<p><strong>${k}:</strong> ${escapeHtml(v)}</p>`).join('') +
		`<p style="white-space:pre-wrap">${escapeHtml(input.message)}</p>`;
	await sendMail({
		kind: 'contact',
		to: CONTACT_EMAIL,
		subject: `[${PUBLIC_APP_NAME}] ${oneLine(input.company)}: talk to us`,
		text,
		html,
		headers: { 'Reply-To': input.email }
	});
}
