import { PUBLIC_APP_NAME } from '$app/env/public';
import { m } from '#lib/paraglide/messages.js';
import { layout } from '#lib/server/emails.ts';
import { absoluteUrl, emailPreferences, type Locale } from '#lib/server/emails/send.ts';
import { logger } from '#lib/server/logger.ts';
import { sendMail } from '#lib/server/mail.ts';
import { SIGN_IN_MINUTES } from '#lib/schemas/auth.ts';

export interface AdminChange {
	change: 'added' | 'removed';
	/** The email of the account that became, or stopped being, an admin. */
	email: string;
	/** Who did it; null when the configuration did (ADMIN_EMAIL). */
	actorEmail: string | null;
}

/** The tab the recent sign-in's code is typed in, named by its email. */
export type CodePlace = 'admin' | 'connections' | 'sign-in' | 'connect' | 'delete';

export interface Recipient {
	id: string;
	email: string;
}

/** The email that tells an admin about a change to the admins, in their language. */
export function adminChangeEmail(change: AdminChange, locale: Locale) {
	const app = PUBLIC_APP_NAME;
	const params = { app, email: change.email, actor: change.actorEmail ?? '' };
	const options = { locale };
	const subject =
		change.change === 'added'
			? m.email_admin_added_subject(params, options)
			: m.email_admin_removed_subject(params, options);
	const body =
		change.change === 'removed'
			? m.email_admin_removed_body(params, options)
			: change.actorEmail
				? m.email_admin_added_body(params, options)
				: m.email_admin_added_by_configuration(params, options);
	const lines = [body, m.email_admin_check(params, options)];
	const action = {
		label: m.email_admin_action(params, options),
		url: absoluteUrl('/settings/admin')
	};
	const signature = m.email_signature(params, options);
	return {
		subject,
		text: `${subject}\n\n${lines.join('\n\n')}\n\n${action.label}: ${action.url}\n\n${signature}\n`,
		html: layout(subject, lines, action, { locale, signature })
	};
}

/**
 * The email with the code that makes an admin's sign-in recent: the code only, no link and no
 * button, so it is typed in the tab that asked for it.
 */
export function adminCodeEmail(code: string, locale: Locale, place: CodePlace = 'admin') {
	const app = PUBLIC_APP_NAME;
	const options = { locale };
	const subject = m.email_admin_code_subject({ app }, options);
	const title = m.instance_reauth_title({}, options);
	const intro =
		place === 'connections'
			? m.email_connections_code_intro({}, options)
			: place === 'sign-in'
				? m.email_sign_in_code_intro({}, options)
				: place === 'connect'
					? m.email_connect_code_intro({}, options)
					: place === 'delete'
						? m.email_delete_code_intro({}, options)
						: m.email_admin_code_intro({}, options);
	const expiry = m.email_admin_code_expiry({ minutes: SIGN_IN_MINUTES }, options);
	const ignore = m.email_magic_link_ignore({}, options);
	const signature = m.email_signature({ app }, options);
	return {
		subject,
		text: `${title}\n\n${intro}\n\n${code}\n\n${expiry}\n\n${ignore}\n\n${signature}\n`,
		html: layout(title, [intro, { code }, expiry], null, { locale, note: ignore, signature })
	};
}

export async function sendAdminCodeEmail(
	to: string,
	code: string,
	locale: Locale,
	place: CodePlace = 'admin'
): Promise<void> {
	await sendMail({ kind: 'admin-code', to, ...adminCodeEmail(code, locale, place) });
}

/**
 * Tells every recipient about a change to the admins. A failed send is logged and recorded,
 * never thrown: the change is already made.
 */
export async function sendAdminChangeEmails(
	change: AdminChange,
	recipients: Recipient[]
): Promise<void> {
	for (const to of recipients) {
		try {
			const prefs = await emailPreferences(to.id);
			const locale: Locale = prefs.locale === 'en' ? 'en' : 'pt-pt';
			await sendMail({ kind: 'admin-change', to: to.email, ...adminChangeEmail(change, locale) });
		} catch (err) {
			logger.error({ err, change: change.change }, 'admin change email not sent');
		}
	}
}
