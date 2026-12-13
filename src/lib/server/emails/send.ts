import { randomBytes } from 'node:crypto';
import { eq, sql, type SQL } from 'drizzle-orm';
import { ORIGIN } from '$app/env/private';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { m } from '#lib/paraglide/messages.js';
import { encodeNotePath } from '#lib/notes/href.ts';
import { db } from '#lib/server/db/index.ts';
import { emailLog, emailPreference, user } from '#lib/server/db/schema.ts';
import { layout } from '#lib/server/emails.ts';
import { logger } from '#lib/server/logger.ts';
import { sendMail } from '#lib/server/mail.ts';
import { isTeamOwnerId } from '#lib/server/teams/state.ts';
import { flowSettings, type EmailId } from './flows';

export type Locale = 'en' | 'pt-pt';
export type Params = Record<string, string | number>;
export interface Link {
	label: string;
	url: string;
}

/** Preferences of a person, created with defaults on first use. */
export async function emailPreferences(
	userId: string,
	defaults: { locale?: string; marketing?: boolean } = {}
) {
	await db
		.insert(emailPreference)
		.values({
			userId,
			locale: defaults.locale === 'en' ? 'en' : 'pt-pt',
			marketing: defaults.marketing ?? false,
			unsubscribeToken: randomBytes(24).toString('base64url')
		})
		.onConflictDoNothing();
	const [row] = await db.select().from(emailPreference).where(eq(emailPreference.userId, userId));
	return row;
}

export async function setMarketingConsent(userId: string, marketing: boolean): Promise<void> {
	await emailPreferences(userId);
	await db
		.update(emailPreference)
		.set({ marketing, updatedAt: new Date() })
		.where(eq(emailPreference.userId, userId));
}

/** The opt-in list of releases and security notices (flow H2), separate from marketing. */
export async function setReleasesConsent(userId: string, releases: boolean): Promise<void> {
	await emailPreferences(userId);
	await db
		.update(emailPreference)
		.set({ releases, updatedAt: new Date() })
		.where(eq(emailPreference.userId, userId));
}

/**
 * Stores the language of a person's emails, creating their preferences when they have none.
 * Called when the language changes: a choice in the switch, and a sign-in.
 */
export async function setEmailLocale(userId: string, locale: string): Promise<void> {
	const wanted = locale === 'en' ? 'en' : 'pt-pt';
	await db
		.insert(emailPreference)
		.values({ userId, locale: wanted, unsubscribeToken: randomBytes(24).toString('base64url') })
		.onConflictDoUpdate({ target: emailPreference.userId, set: { locale: wanted } });
}

/** The language of a person's account, as their emails use it. Writes nothing. */
export async function accountLocale(userId: string): Promise<Locale> {
	const [row] = await db
		.select({ locale: emailPreference.locale })
		.from(emailPreference)
		.where(eq(emailPreference.userId, userId));
	return row?.locale === 'en' ? 'en' : 'pt-pt';
}

export type EmailList = 'marketing' | 'releases';

/** Leaves one list without signing in: marketing (the default) or releases and security notices. */
export async function unsubscribeByToken(
	token: string,
	list: EmailList = 'marketing'
): Promise<boolean> {
	const rows = await db
		.update(emailPreference)
		.set(list === 'releases' ? { releases: false } : { marketing: false, updatedAt: new Date() })
		.where(eq(emailPreference.unsubscribeToken, token))
		.returning({ id: emailPreference.userId });
	return rows.length > 0;
}

/**
 * Whether the person `userId` (an SQL expression) is in the marketing pause: E3 went after
 * the last use of any of their connections. Every marketing email waits until their
 * assistant is active again; service emails and the releases list go on (decision 0033).
 */
export function marketingPausedSql(userId: SQL): SQL {
	return sql`exists (
		select 1 from ${emailLog} paused
		where paused.user_id = ${userId} and paused.email_id = 'E3'
			and paused.sent_at > coalesce(
				(select max(c.last_used_at) from connection c where c.user_id = ${userId}),
				'-infinity'::timestamptz
			)
	)`;
}

export async function marketingPaused(userId: string): Promise<boolean> {
	const [row] = await db.execute<{ paused: boolean }>(
		sql`select ${marketingPausedSql(sql`${userId}`)} as paused`
	);
	return row?.paused === true;
}

type MessageFn = (inputs: Params, options: { locale: Locale }) => string;

export function text(key: string, params: Params, locale: Locale): string {
	const fn = (m as unknown as Record<string, MessageFn | undefined>)[key];
	if (!fn) throw new Error(`Missing email message ${key}`);
	return fn(params, { locale });
}

/** A date as the person reads it, in Lisbon time. */
export function formatDate(date: Date, locale: Locale): string {
	return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'pt-PT', {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		timeZone: 'Europe/Lisbon'
	}).format(date);
}

/** A date and its time as the person reads them, in Lisbon time. */
export function formatDateTime(date: Date, locale: Locale): string {
	return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'pt-PT', {
		day: 'numeric',
		month: 'long',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/Lisbon'
	}).format(date);
}

/** The name of a plan in the person's language (the plan id when it has no name). */
export function planName(id: string, locale: Locale): string {
	try {
		return text(`plan_name_${id}`, {}, locale);
	} catch {
		return id;
	}
}

export function absoluteUrl(path: string): string {
	return new URL(path, ORIGIN).href;
}

export function noteUrl(path: string): string {
	return absoluteUrl(`/notes/${encodeNotePath(path)}`);
}

/** Where each email's single button leads. */
function actionPath(id: EmailId, params: Params): string {
	const paths: Partial<Record<EmailId, string>> = {
		A1: '/notes',
		A2: '/ligar/claude',
		A3: '/ligar/claude',
		A4: '/notes',
		A5: typeof params.path === 'string' ? `/notes/${encodeNotePath(params.path)}` : '/notes',
		A6: '/notes',
		A7: '/folder/Skills',
		A8: '/settings/sharing',
		A9: '/notes',
		B1: '/notes',
		C1: '/settings/plan',
		C2: '/settings/plan',
		C3: '/settings/plan',
		C4: '/settings/plan',
		C5: '/notes',
		D1: '/settings/plan',
		D2: '/settings/plan',
		D3: '/settings/plan',
		D4: '/settings/plan',
		D5: '/settings/plan',
		D6: '/settings/plan',
		D7: '/settings/data',
		D8: '/settings/plan',
		D9: '/notes',
		D10: '/settings/plan',
		D1T: '/settings/team',
		D2T: '/settings/team',
		D3T: '/settings/team',
		D4T: '/settings/team',
		D5T: '/settings/team',
		D6T: '/settings/team',
		D8T: '/settings/team',
		E1: '/notes',
		E2: '/notes',
		E3: '/notes',
		E4: '/settings/connections',
		F7: '/empresas#contact',
		P1: '/settings/sign-in',
		S1: '/shared'
	};
	return paths[id] ?? (id.startsWith('F') ? '/settings/team' : '/notes');
}

/** Content written by people (flow H) instead of the messages of an email id. */
export interface WrittenContent {
	subject: string;
	/** Plain-text body. */
	text: string;
	/** Sanitised HTML body. */
	html: string;
	/** The hidden preview line: the first line of the text, without markdown. */
	preheader?: string;
	action: Link;
}

export interface SendOptions {
	/** Sends at most once per key; the id by default. */
	key?: string;
	params?: Params | ((locale: Locale) => Params);
	/** Plain links under the text (notes to pick up again). The email keeps one button. */
	links?: Link[];
	content?: (locale: Locale) => WrittenContent;
	/** An absolute address for the button instead of the email's own page. */
	actionUrl?: string;
	/** Texts of a variant of the email: `email_<id>_<variant>_*` instead of `email_<id>_*`. */
	variant?: string;
}

/**
 * Sends one lifecycle email to a person, at most once per `key` (the id by default).
 * Marketing emails need the person's consent and wait while the person is in the marketing
 * pause after E3; `releases` emails need their opt-in to that list; transactional ones
 * always go. Returns whether it was sent.
 */
export async function sendFlowEmail(
	userId: string,
	id: EmailId,
	opts: SendOptions = {}
): Promise<boolean> {
	return (await sendFlowEmailResult(userId, id, opts)) === 'sent';
}

/** Like `sendFlowEmail`, telling a send that failed apart from one that did not apply. */
export async function sendFlowEmailResult(
	userId: string,
	id: EmailId,
	opts: SendOptions = {}
): Promise<'sent' | 'skipped' | 'failed'> {
	const settings = flowSettings();
	if (!settings.enabled(id)) return 'skipped';
	// The account that owns a team space is nobody's: it never gets email.
	if (isTeamOwnerId(userId)) return 'skipped';
	const [person] = await db.select().from(user).where(eq(user.id, userId));
	if (!person) return 'skipped';
	const prefs = await emailPreferences(userId);
	const category = settings.category(id);
	if (category === 'marketing' && !prefs.marketing) return 'skipped';
	if (category === 'marketing' && (await marketingPaused(userId))) return 'skipped';
	if (category === 'releases' && !prefs.releases) return 'skipped';

	const key = opts.key ?? id;
	const claimed = await db
		.insert(emailLog)
		.values({ userId, emailId: id, key })
		.onConflictDoNothing()
		.returning({ id: emailLog.id });
	if (claimed.length === 0) return 'skipped';

	const locale: Locale = prefs.locale === 'en' ? 'en' : 'pt-pt';
	const extra = typeof opts.params === 'function' ? opts.params(locale) : opts.params;
	const params: Params = { app: PUBLIC_APP_NAME, ...extra };
	const signature = text('email_signature', params, locale);
	const unsubscribeUrl = absoluteUrl(
		`/email/unsubscribe/${prefs.unsubscribeToken}${category === 'releases' ? '?list=releases' : ''}`
	);
	const unsubscribe =
		category === 'transactional'
			? undefined
			: {
					label: text(
						category === 'releases' ? 'email_unsubscribe_releases' : 'email_unsubscribe',
						params,
						locale
					),
					url: unsubscribeUrl
				};

	let subject: string;
	let plain: string;
	let html: string;
	if (opts.content) {
		const c = opts.content(locale);
		subject = c.subject;
		plain = [c.text, '', `${c.action.label}: ${c.action.url}`].join('\n');
		html = layout(c.subject, { html: c.html }, c.action, {
			locale,
			preheader: c.preheader,
			signature,
			unsubscribe
		});
	} else {
		const lower = opts.variant ? `${id.toLowerCase()}_${opts.variant}` : id.toLowerCase();
		const title = text(`email_${lower}_title`, params, locale);
		const lines = text(`email_${lower}_body`, params, locale).split('\n').filter(Boolean);
		const action = {
			label: text(`email_${lower}_action`, params, locale),
			url: opts.actionUrl ?? absoluteUrl(actionPath(id, params))
		};
		subject = text(`email_${lower}_subject`, params, locale);
		plain = [
			title,
			'',
			...lines,
			...(opts.links?.length ? ['', ...opts.links.map((l) => `${l.label}: ${l.url}`)] : []),
			'',
			`${action.label}: ${action.url}`
		].join('\n');
		html = layout(title, lines, action, { locale, links: opts.links, signature, unsubscribe });
	}
	try {
		await sendMail({
			kind: id,
			to: person.email,
			subject,
			text: [plain, '', signature, unsubscribe ? `\n${unsubscribe.label}: ${unsubscribe.url}` : '']
				.join('\n')
				.trim(),
			html,
			headers: unsubscribe
				? {
						'List-Unsubscribe': `<${unsubscribeUrl}>`,
						'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
					}
				: undefined
		});
		return 'sent';
	} catch (err) {
		// Not sent: free the key so the next tick tries again.
		await db.delete(emailLog).where(eq(emailLog.id, claimed[0].id));
		logger.error({ err, id, userId }, 'lifecycle email failed');
		return 'failed';
	}
}
