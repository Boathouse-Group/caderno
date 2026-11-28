import { PUBLIC_APP_NAME } from '$app/env/public';
import { ORIGIN } from '$app/env/private';
import { m } from '#lib/paraglide/messages.js';
import { SIGN_IN_MINUTES } from '#lib/schemas/auth.ts';
import { sendMail } from './mail';

function escapeHtml(value: string): string {
	return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

type Link = { label: string; url: string };

/**
 * The brand at the top of every email: the Passagem mark as a PNG (most email clients show no
 * SVG), served by the app from `static/email-logo.png` at a stable path, and the name as text.
 */
function brand(): string {
	const logo = escapeHtml(new URL('/email-logo.png', ORIGIN).href);
	return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 32px"><tr>
<td style="padding:0 10px 0 0;vertical-align:middle"><img src="${logo}" width="56" height="28" alt="${escapeHtml(m.email_logo_alt())}" style="display:block;border:0;width:56px;height:28px"></td>
<td style="vertical-align:middle;font-family:'Fraunces',Georgia,serif;font-size:22px;font-weight:600;color:#1A1D24">${escapeHtml(PUBLIC_APP_NAME)}</td>
</tr></table>`;
}

/** A paragraph of an email, or a code to type, shown large and spaced. */
type Paragraph = string | { code: string };

function paragraph(p: Paragraph): string {
	if (typeof p === 'string') return `<p style="margin:0 0 16px">${escapeHtml(p)}</p>`;
	return `<p style="margin:0 0 20px;font-family:Menlo,Consolas,'Courier New',monospace;font-size:32px;font-weight:600;letter-spacing:6px;color:#1A1D24">${escapeHtml(p.code)}</p>`;
}

/**
 * Plain, brand-coloured layout shared by every email: paragraphs of text (or sanitised HTML
 * written by people), optional plain links, one button and an optional note under it.
 */
export function layout(
	title: string,
	paragraphs: Paragraph[] | { html: string },
	/** The email's one button; null for an email with none (a code to type). */
	action: Link | null,
	footer: { links?: Link[]; note?: string; signature?: string; unsubscribe?: Link } = {}
): string {
	const body = Array.isArray(paragraphs)
		? paragraphs.map(paragraph).join('')
		: `<div style="font-size:16px;line-height:1.5">${paragraphs.html}</div>`;
	const links = footer.links?.length
		? `<ul style="margin:0 0 16px;padding-left:20px">${footer.links
				.map(
					(l) =>
						`<li style="margin:0 0 8px"><a href="${escapeHtml(l.url)}" style="color:#123E86">${escapeHtml(l.label)}</a></li>`
				)
				.join('')}</ul>`
		: '';
	return `<!doctype html><html><body style="margin:0;background:#FFFFFF;font-family:'DM Sans',Arial,sans-serif;color:#1A1D24">
<div style="max-width:520px;margin:0 auto;padding:40px 24px">
${brand()}
<h1 style="font-family:'Fraunces',Georgia,serif;font-size:28px;font-weight:600;line-height:1.2;margin:0 0 16px">${escapeHtml(title)}</h1>
${body}${links}
${action ? `<p style="margin:32px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#89CDFC;color:#1A1D24;text-decoration:none;font-size:15px;font-weight:600;padding:12px 20px;border-radius:8px;border:1px solid #89CDFC">${escapeHtml(action.label)}</a></p>` : ''}
${footer.note ? `<p style="margin:0 0 24px;color:#5A5F6B">${escapeHtml(footer.note)}</p>` : ''}${footer.signature ? `<p style="margin:0 0 24px">${escapeHtml(footer.signature)}</p>` : ''}${footer.unsubscribe ? `<p style="margin:0;font-size:13px;color:#5A5F6B"><a href="${escapeHtml(footer.unsubscribe.url)}" style="color:#5A5F6B">${escapeHtml(footer.unsubscribe.label)}</a></p>` : ''}
</div></body></html>`;
}

/**
 * The sign-in email: the code first, to type on the sign-in page (on another device too), then
 * the link, which signs in on the device that opens it. Without a code, only the link.
 */
export async function sendSignInEmail(
	to: string,
	sign: { url: string; code: string | null }
): Promise<void> {
	const app = PUBLIC_APP_NAME;
	const minutes = SIGN_IN_MINUTES;
	const title = m.email_magic_link_title({ app });
	const ignore = m.email_magic_link_ignore();
	const action = { label: m.email_magic_link_action(), url: sign.url };
	if (sign.code === null) {
		const body = m.email_magic_link_body({ minutes });
		await sendMail({
			kind: 'sign-in',
			to,
			subject: m.email_magic_link_subject({ app }),
			text: `${title}\n\n${body}\n\n${sign.url}\n\n${ignore}\n`,
			html: layout(title, [body, ignore], action)
		});
		return;
	}
	const intro = m.email_sign_in_code();
	const expiry = m.email_sign_in_expiry({ minutes });
	const link = m.email_sign_in_link();
	await sendMail({
		kind: 'sign-in',
		to,
		subject: m.email_sign_in_subject({ app }),
		text: `${title}\n\n${intro}\n\n${sign.code}\n\n${expiry}\n\n${link}\n${sign.url}\n\n${ignore}\n`,
		html: layout(title, [intro, { code: sign.code }, expiry, link], action, { note: ignore })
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
	await sendMail({
		kind: 'team-invitation',
		to: input.to,
		subject: title,
		text: `${title}\n\n${lines.join('\n\n')}\n\n${input.url}\n`,
		html: layout(title, lines, { label: m.email_team_invite_action(), url: input.url })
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
		input.access === 'write' ? m.email_share_body_write() : m.email_share_body_read(),
		m.email_share_signup({ app })
	];
	await sendMail({
		kind: 'share-invitation',
		to: input.to,
		subject: title,
		text: `${title}\n\n${lines.join('\n\n')}\n\n${input.url}\n`,
		html: layout(title, lines, { label: m.email_share_action(), url: input.url })
	});
}
