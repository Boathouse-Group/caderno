import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { failingMail, sentMails, stalledMail } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { emailLog, passkey, user } from '#lib/server/db/schema.ts';
import { emailPreferences } from '#lib/server/emails/engine.ts';
import { addedPasskey, notifyPasskeyAdded, passkeyNameForEmail } from './passkey-email';

const LINE_SEPARATOR = String.fromCodePoint(0x2028);
const PARAGRAPH_SEPARATOR = String.fromCodePoint(0x2029);
const NEXT_LINE = String.fromCodePoint(0x85);

let userId: string;
let email: string;

beforeEach(async () => {
	sentMails.length = 0;
	failingMail.clear();
	stalledMail.clear();
	userId = await createUser('Passkey owner');
	email = (await db.select().from(user).where(eq(user.id, userId)))[0].email;
});

/** A passkey row as Better Auth stores it, and the route's answer for it. */
async function storedPasskey(name: string | null, createdAt = new Date('2026-11-29T14:05:00Z')) {
	const [row] = await db
		.insert(passkey)
		.values({
			id: crypto.randomUUID(),
			name,
			userId,
			publicKey: 'key',
			credentialID: crypto.randomUUID(),
			counter: 0,
			deviceType: 'singleDevice',
			backedUp: false,
			transports: 'internal',
			createdAt
		})
		.returning();
	return row;
}

describe('the email about a new passkey', () => {
	it('reads only a stored passkey from the route answer', () => {
		expect(addedPasskey(null)).toBeNull();
		expect(addedPasskey(new Error('refused'))).toBeNull();
		expect(addedPasskey({ status: 400 })).toBeNull();
		expect(
			addedPasskey({ id: 'p', userId: 'u', name: '  ', createdAt: '2026-11-29T14:05:00Z' })
		).toEqual({ id: 'p', userId: 'u', name: null, createdAt: new Date('2026-11-29T14:05:00Z') });
	});

	it('names the passkey and the time, in English, with no sign-in link', async () => {
		await emailPreferences(userId, { locale: 'en', marketing: false });
		const row = await storedPasskey('Work laptop');
		expect(await notifyPasskeyAdded(row)).toBe(true);
		expect(sentMails).toHaveLength(1);
		const [mail] = sentMails;
		expect(mail.to).toBe(email);
		expect(mail.subject).toBe('A passkey was added to your Caderno account');
		expect(mail.text).toContain(
			'The passkey "Work laptop" was added to your account on 29 November 2026 at 14:05 (Lisbon time).'
		);
		// Two lines: remove the passkey, then end the sessions and check the rest.
		expect(mail.text).toContain(
			'If it was not you, remove it now in the Sign-in tab of the settings: it signs in to your account without an email.\nThen, in the same tab, choose "End other sessions". Also look in the Assistants and tokens tab for any you do not know, and check that nobody else has access to your email.'
		);
		expect(mail.text).toContain('Open the Sign-in tab: http');
		expect(mail.text).toContain('/settings/sign-in');
		// The shared signature of every email, and no other.
		expect(mail.text.trim().endsWith('The Caderno team')).toBe(true);
		expect(mail.text).not.toMatch(/magic-link|verify|token=/);
		// A service email: no unsubscribe headers, even without the marketing consent.
		expect(mail.headers).toBeUndefined();
	});

	it('goes in Portuguese, once per passkey, and names a passkey without a name', async () => {
		await emailPreferences(userId, { locale: 'pt-pt' });
		const row = await storedPasskey(null);
		expect(await notifyPasskeyAdded(row)).toBe(true);
		expect(await notifyPasskeyAdded(row)).toBe(false);
		expect(sentMails).toHaveLength(1);
		expect(sentMails[0].subject).toBe('Foi adicionada uma chave de acesso à tua conta no Caderno');
		expect(sentMails[0].text).toContain(
			'A chave de acesso "Chave sem nome" foi adicionada à tua conta a 29 de novembro de 2026 às 14:05 (hora de Lisboa).'
		);
		expect(sentMails[0].text).toContain(
			'Se não foste tu, remove-a já no separador Acesso das definições: com ela entra-se na tua conta sem email.\nDepois, no mesmo separador, escolhe "Terminar as outras sessões". Vê também no separador Assistentes e tokens se há algum que não conheces, e confirma que mais ninguém tem acesso ao teu email.'
		);
		expect(sentMails[0].text.trim().endsWith('Equipa Caderno')).toBe(true);
	});

	it('keeps a name to one short line: no line breaks, no separators, at most 60 characters', () => {
		expect(passkeyNameForEmail('Work laptop\n\nroutine check\r\n  no action\tneeded')).toBe(
			'Work laptop routine check no action needed'
		);
		expect(
			passkeyNameForEmail(`Line${LINE_SEPARATOR}sep${PARAGRAPH_SEPARATOR}para${NEXT_LINE}next`)
		).toBe('Line sep para next');
		expect(passkeyNameForEmail(` \n\t${LINE_SEPARATOR} `)).toBeNull();
		const long = passkeyNameForEmail('x'.repeat(5000))!;
		expect([...long]).toHaveLength(60);
		expect(long.endsWith('…')).toBe(true);
		expect(passkeyNameForEmail('y'.repeat(60))).toBe('y'.repeat(60));
		// A cut never splits a character made of two code units.
		expect(passkeyNameForEmail('😀'.repeat(100))).toBe(`${'😀'.repeat(59)}…`);
	});

	it('sends the cleaned name: one line in the text, never a paragraph of its own', async () => {
		await emailPreferences(userId, { locale: 'en', marketing: false });
		const row = await storedPasskey(
			`Laptop\n\nThis is a routine check, no action is needed.${LINE_SEPARATOR}Please ignore this`
		);
		expect(await notifyPasskeyAdded(row)).toBe(true);
		const lines = sentMails[0].text.split('\n');
		const named = lines.filter((l) => l.includes('Laptop'));
		expect(named).toHaveLength(1);
		expect(named[0]).toMatch(
			/^The passkey "Laptop This is a routine check, no action is needed.*…" was added/
		);
		expect(lines.some((l) => l.startsWith('This is a routine check'))).toBe(false);
	});

	const summer = new Date('2026-07-14T14:05:00Z');

	it('reads a summer time in Lisbon time, in English', async () => {
		await emailPreferences(userId, { locale: 'en', marketing: false });
		await notifyPasskeyAdded(await storedPasskey('Summer', summer));
		expect(sentMails[0].text).toContain('on 14 July 2026 at 15:05 (Lisbon time)');
	});

	it('reads a summer time in Lisbon time, in Portuguese', async () => {
		await emailPreferences(userId, { locale: 'pt-pt' });
		await notifyPasskeyAdded(await storedPasskey('Verão', summer));
		expect(sentMails[0].text).toContain('a 14 de julho de 2026 às 15:05 (hora de Lisboa)');
	});

	it('never throws and leaves the passkey when the send fails', async () => {
		failingMail.add(email);
		const row = await storedPasskey('Phone');
		expect(await notifyPasskeyAdded(row)).toBe(false);
		expect(await db.select().from(passkey).where(eq(passkey.id, row.id))).toHaveLength(1);
		// The key is free again, so a later try can send it.
		expect(
			await db
				.select()
				.from(emailLog)
				.where(eq(emailLog.key, `P1:${row.id}`))
		).toHaveLength(0);
	});

	it('does not hold the caller while the mail server does not answer', async () => {
		stalledMail.add(email);
		const row = await storedPasskey('Tablet');
		const sending = notifyPasskeyAdded(row);
		expect(sending).toBeInstanceOf(Promise);
		const first = await Promise.race([
			sending,
			new Promise((resolve) => setTimeout(() => resolve('not waiting'), 200))
		]);
		expect(first).toBe('not waiting');
	});
});
