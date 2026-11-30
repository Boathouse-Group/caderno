import { PUBLIC_APP_NAME } from '$app/env/public';
import { ORIGIN } from '$app/env/private';
import { m } from '#lib/paraglide/messages.js';
import { getLocale, type Locale } from '#lib/paraglide/runtime.js';
import { SIGN_IN_MINUTES } from '#lib/schemas/auth.ts';
import { sendMail } from './mail';

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

type Link = { label: string; url: string };

/**
 * The design system's tokens (`theme.css`), written out, since email clients read no CSS
 * variables: paper, ink, muted ink, navy links and the sky of the primary button.
 */
const PAPER = '#FFFFFF';
const INK = '#1A1D24';
const INK_MUTED = '#5A5F6B';
const NAVY = '#123E86';
const SKY = '#89CDFC';
const SANS = "'DM Sans',Arial,sans-serif";
const SERIF = "'Fraunces',Georgia,serif";

/**
 * The brand at the top of every email: the Passagem mark as a PNG (most email clients show no
 * SVG), served by the app from `static/email-logo.png` at a stable path, and the name as text.
 * The mark is decorative, so its alt is empty and a reader hears the name once.
 */
function brand(): string {
	const logo = escapeHtml(new URL('/email-logo.png', ORIGIN).href);
	return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 32px"><tr>
<td style="padding:0 10px 0 0;vertical-align:middle"><img src="${logo}" width="56" height="28" alt="" style="display:block;border:0;width:56px;height:28px"></td>
<td style="vertical-align:middle;font-family:${SERIF};font-size:22px;font-weight:600;color:${INK}">${escapeHtml(PUBLIC_APP_NAME)}</td>
</tr></table>`;
}

/** A paragraph of an email, or a code to type, shown large and spaced. */
type Paragraph = string | { code: string };

function paragraph(p: Paragraph): string {
	if (typeof p === 'string') return `<p style="margin:0 0 16px">${escapeHtml(p)}</p>`;
	return `<p style="margin:0 0 20px;font-family:Menlo,Consolas,'Courier New',monospace;font-size:32px;font-weight:600;letter-spacing:6px;color:${INK}">${escapeHtml(p.code)}</p>`;
}

/**
 * The one button: a table cell with the sky background and the padding, which Outlook for
 * Windows keeps, around a link with the `text-button` size (14 / 20 px) and the 44 px height
 * of the app's buttons.
 */
function button(action: Link): string {
	return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:32px 0"><tr>
<td bgcolor="${SKY}" style="background:${SKY};border-radius:8px;padding:12px 18px"><a href="${escapeHtml(action.url)}" style="display:inline-block;font-family:${SANS};font-size:14px;line-height:20px;font-weight:600;color:${INK};text-decoration:none">${escapeHtml(action.label)}</a></td>
</tr></table>`;
}

export interface LayoutOptions {
	/** The language of the email, for `lang`. */
	locale: Locale;
	/** The hidden line that inboxes show next to the subject; the first paragraph by default. */
	preheader?: string;
	/** Plain links under the text. */
	links?: Link[];
	/** A muted line under the button. */
	note?: string;
	signature?: string;
	unsubscribe?: Link;
}

/**
 * Plain, brand-coloured layout shared by every email: paragraphs of text (or sanitised HTML
 * written by people), optional plain links, one button and an optional note under it. Tables
 * hold the width and the background, so Outlook for Windows draws it as other clients do. The
 * app is light only, and so are its emails.
 */
export function layout(
	title: string,
	paragraphs: Paragraph[] | { html: string },
	/** The email's one button; null for an email with none (a code to type). */
	action: Link | null,
	options: LayoutOptions
): string {
	const body = Array.isArray(paragraphs)
		? paragraphs.map(paragraph).join('')
		: `<div>${paragraphs.html}</div>`;
	const preheader =
		options.preheader ??
		(Array.isArray(paragraphs) ? paragraphs.find((p) => typeof p === 'string') : undefined);
	const links = options.links?.length
		? `<ul style="margin:0 0 16px;padding-left:20px">${options.links
				.map(
					(l) =>
						`<li style="margin:0 0 8px"><a href="${escapeHtml(l.url)}" style="color:${NAVY}">${escapeHtml(l.label)}</a></li>`
				)
				.join('')}</ul>`
		: '';
	const lang = options.locale === 'en' ? 'en' : 'pt-PT';
	return `<!doctype html><html lang="${lang}"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>${escapeHtml(title)}</title>
</head><body style="margin:0;padding:0;background:${PAPER}">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${PAPER};mso-hide:all">${escapeHtml(preheader)}</div>\n` : ''}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${PAPER}" style="background:${PAPER}"><tr><td align="center" style="padding:40px 24px">
<!--[if mso]><table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px"><tr><td style="font-family:${SANS};font-size:16px;line-height:1.5;color:${INK};text-align:left">
${brand()}
<h1 style="font-family:${SERIF};font-size:28px;font-weight:600;line-height:1.2;color:${INK};margin:0 0 16px">${escapeHtml(title)}</h1>
${body}${links}
${action ? button(action) : ''}
${options.note ? `<p style="margin:0 0 24px;color:${INK_MUTED}">${escapeHtml(options.note)}</p>` : ''}${options.signature ? `<p style="margin:0 0 24px">${escapeHtml(options.signature)}</p>` : ''}${options.unsubscribe ? `<p style="margin:0;font-size:13px;color:${INK_MUTED}"><a href="${escapeHtml(options.unsubscribe.url)}" style="color:${INK_MUTED}">${escapeHtml(options.unsubscribe.label)}</a></p>` : ''}
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
}

/** The plain-text part: the title, the paragraphs, the button as "Label: url" and the signature. */
function plainText(title: string, lines: string[], action: Link, signature: string): string {
	return `${title}\n\n${lines.join('\n\n')}\n\n${action.label}: ${action.url}\n\n${signature}\n`;
}

/**
 * The sign-in email: the code first, to type on the sign-in page (on another device too), then
 * the link, which signs in on the device that opens it.
 */
export async function sendSignInEmail(
	to: string,
	sign: { url: string; code: string }
): Promise<void> {
	const app = PUBLIC_APP_NAME;
	const minutes = SIGN_IN_MINUTES;
	const title = m.email_magic_link_title({ app });
	const ignore = m.email_magic_link_ignore();
	const action = { label: m.email_magic_link_action(), url: sign.url };
	const intro = m.email_sign_in_code();
	const expiry = m.email_sign_in_expiry({ minutes });
	const link = m.email_sign_in_link();
	const signature = m.email_signature({ app });
	await sendMail({
		kind: 'sign-in',
		to,
		subject: m.email_sign_in_subject({ app }),
		text: `${title}\n\n${intro}\n\n${sign.code}\n\n${expiry}\n\n${link}\n${sign.url}\n\n${ignore}\n\n${signature}\n`,
		html: layout(title, [intro, { code: sign.code }, expiry, link], action, {
			locale: getLocale(),
			note: ignore,
			signature
		})
	});
}

/** Transactional: a team admin invited this email to their team. */
export async function sendTeamInvitationEmail(input: {
	to: string;
	adminName: string;
	teamName: string;
	url: string;
	hasAccount: boolean;
}): Promise<void> {
	const app = PUBLIC_APP_NAME;
	const title = m.email_team_invite_title({ admin: input.adminName, team: input.teamName });
	const lines = [
		m.email_team_invite_body({ team: input.teamName }),
		input.hasAccount ? m.email_team_invite_where() : m.email_team_invite_signup({ app })
	];
	const action = { label: m.email_team_invite_action(), url: input.url };
	const signature = m.email_signature({ app });
	await sendMail({
		kind: 'team-invitation',
		to: input.to,
		subject: title,
		text: plainText(title, lines, action, signature),
		html: layout(title, lines, action, { locale: getLocale(), signature })
	});
}

/**
 * Transactional: someone shared a folder with an email that has no account yet. After the
 * sign-up the folder waits for the person's answer; an account gets S1 instead.
 */
export async function sendShareInvitationEmail(input: {
	to: string;
	ownerName: string;
	folderName: string;
	access: 'read' | 'write';
	url: string;
}): Promise<void> {
	const app = PUBLIC_APP_NAME;
	const title = m.email_share_title({ owner: input.ownerName, folder: input.folderName });
	const lines = [
		input.access === 'write' ? m.email_s1_access_write() : m.email_s1_access_read(),
		m.email_share_signup({ app })
	];
	const action = { label: m.email_share_action({ app }), url: input.url };
	const signature = m.email_signature({ app });
	await sendMail({
		kind: 'share-invitation',
		to: input.to,
		subject: title,
		text: plainText(title, lines, action, signature),
		html: layout(title, lines, action, { locale: getLocale(), signature })
	});
}
