import { beforeEach, describe, expect, it } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { sentMails } from '../../../tests/setup/mail';
import { adminChangeEmail, adminCodeEmail } from './admin/emails';
import { text } from './emails/send';
import { layout, sendShareInvitationEmail, sendTeamInvitationEmail } from './emails';

type SentMail = (typeof sentMails)[number] & { html: string };

describe('email layout', () => {
	const html = layout(
		'Title & more',
		['First line of the body.', 'Second line.'],
		{ label: 'Open', url: 'https://example.test/open' },
		{ locale: 'en' }
	);

	it('has a head with the charset, the viewport and the title', () => {
		expect(html.startsWith('<!doctype html><html lang="en"><head>')).toBe(true);
		expect(html).toContain('<meta charset="utf-8">');
		expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
		expect(html).toContain('<title>Title &#38; more</title>');
	});

	it('says its language: pt-PT for Portuguese, en for English', () => {
		expect(layout('T', ['B'], null, { locale: 'pt-pt' })).toContain('<html lang="pt-PT">');
		expect(layout('T', ['B'], null, { locale: 'en' })).toContain('<html lang="en">');
	});

	it('is light only, as the app', () => {
		expect(html).toContain('<meta name="color-scheme" content="light only">');
		expect(html).toContain('<meta name="supported-color-schemes" content="light only">');
	});

	it('starts the body with a hidden preheader, the first line of the text by default', () => {
		expect(html).toMatch(
			/<body[^>]*>\n<div style="display:none;[^"]*mso-hide:all">First line of the body\.<\/div>/
		);
		const own = layout('T', { html: '<h2>Hi</h2>' }, null, { locale: 'en', preheader: 'Hi' });
		expect(own).toMatch(/<body[^>]*>\n<div style="display:none;[^"]*">Hi<\/div>/);
		// A code is never the preview: the line that introduces it is.
		const code = layout('T', ['Type this code:', { code: '123456' }], null, { locale: 'en' });
		expect(code).toContain('mso-hide:all">Type this code:</div>');
		expect(layout('T', { html: '<p>x</p>' }, null, { locale: 'en' })).not.toContain('display:none');
	});

	it('shows the logo as a decorative PNG from the app, with a fixed size, then the name', () => {
		const logo = new URL('/email-logo.png', ORIGIN).href;
		expect(html).toContain(`<img src="${logo}" width="56" height="28" alt="" `);
		expect(html).toContain(`>${PUBLIC_APP_NAME}</td>`);
		expect(html).not.toContain('<svg');
	});

	it('holds the width and the white background in tables, for Outlook', () => {
		expect(html).toContain(
			'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#FFFFFF" style="background:#FFFFFF">'
		);
		expect(html).toContain(
			'<!--[if mso]><table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0">'
		);
		expect(html).toContain('style="max-width:520px"');
		expect(html).toContain('font-size:16px;line-height:1.5;color:#1A1D24');
	});

	it('draws the button as a sky table cell with ink text of the button size', () => {
		expect(html).toContain(
			'<td bgcolor="#89CDFC" style="background:#89CDFC;border-radius:8px;padding:12px 18px"><a href="https://example.test/open"'
		);
		expect(html).toContain('font-size:14px;line-height:20px;font-weight:600;color:#1A1D24');
		expect(html).not.toContain('background:#123E86');
		expect(html).not.toMatch(/#CA4A25|#1F7A7A|#14213D|#FFFDFA/i);
		expect(layout('T', ['B'], null, { locale: 'en' })).not.toContain('bgcolor="#89CDFC"');
	});
});

describe('the invitation emails', () => {
	beforeEach(() => {
		sentMails.length = 0;
	});

	it('write the button as "Label: url" in the text and end with the signature', async () => {
		await sendTeamInvitationEmail({
			to: 'invited@example.test',
			adminName: 'Ana',
			teamName: 'Alfa',
			url: 'https://example.test/settings/plan',
			hasAccount: true
		});
		await sendShareInvitationEmail({
			to: 'friend@example.test',
			ownerName: 'Ana',
			folderName: 'Projects',
			access: 'read',
			url: 'https://example.test/login'
		});
		const [team, share] = sentMails as SentMail[];
		const signature = `The ${PUBLIC_APP_NAME} team`;
		expect(team.text).toContain('See the invitation: https://example.test/settings/plan');
		expect(team.text.trim().endsWith(signature)).toBe(true);
		expect(team.html).toContain(signature);

		expect(share.subject).toBe('Ana wants to share the folder "Projects" with you');
		expect(share.text).toContain('You will be able to read its notes, and so will your assistant.');
		expect(share.text).toContain(`Sign in to ${PUBLIC_APP_NAME}: https://example.test/login`);
		expect(share.text.trim().endsWith(signature)).toBe(true);
		expect(share.html).toContain(signature);
	});
});

describe('the Admin tab emails', () => {
	it('are signed, and the change email writes its button as "Label: url"', () => {
		const change = adminChangeEmail(
			{ change: 'added', email: 'new@example.test', actorEmail: 'boss@example.test' },
			'en'
		);
		expect(change.text).toMatch(/Open the Admin tab: https?:\/\/\S+\/settings\/admin\n/);
		expect(change.text.trim().endsWith(`The ${PUBLIC_APP_NAME} team`)).toBe(true);
		expect(change.html).toContain(`The ${PUBLIC_APP_NAME} team`);
		const code = adminCodeEmail('123456', 'pt-pt');
		expect(code.text.trim().endsWith(`Equipa ${PUBLIC_APP_NAME}`)).toBe(true);
		expect(code.html).toContain('<html lang="pt-PT">');
	});
});

describe('F23', () => {
	it('says "day" for one day left and "days" for more', () => {
		const team = 'Alfa';
		expect(text('email_f23_subject', { days: 1, team }, 'pt-pt')).toBe(
			'Falta 1 dia da experiência da equipa Alfa'
		);
		expect(text('email_f23_title', { days: 3, team }, 'pt-pt')).toBe(
			'Faltam 3 dias da experiência da equipa Alfa'
		);
		expect(text('email_f23_subject', { days: 1, team }, 'en')).toBe("1 day left in Alfa's trial");
		expect(text('email_f23_title', { days: 7, team }, 'en')).toBe("7 days left in Alfa's trial");
	});
});
