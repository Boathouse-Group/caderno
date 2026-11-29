import { expect, type Locator, type Page } from '@playwright/test';
import { sql } from './database';
import { existingEmailIds, signInCode, waitForEmail } from './mailpit';

/** Makes every session of the account an hour old: open, but not a recent sign-in. */
export async function ageSessions(email: string): Promise<void> {
	await sql(
		`update session set created_at = now() - interval '1 hour'
		where user_id = (select id from "user" where email = $1)`,
		[email]
	);
}

/** A platform authenticator that holds discoverable credentials and always verifies the user. */
export async function addVirtualAuthenticator(page: Page): Promise<void> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true
		}
	});
}

/** The subject of the email with the recent sign-in's code, in English. */
const codeEmail = (subject: string) => subject.startsWith('Your code to confirm it is you');

/** Confirms the sign-in with a code by email in the window; returns the code email's text. */
export async function confirmWithCode(dialog: Locator, email: string): Promise<string> {
	await expect(dialog).toBeVisible();
	const sentBefore = await existingEmailIds(email);
	await dialog.getByTestId('recent-sign-in-send').click();
	await expect(dialog.getByTestId('recent-sign-in-sent')).toContainText(email);
	const mail = await waitForEmail(email, 30_000, sentBefore, codeEmail);
	await dialog.locator('input[name="code"]').fill(signInCode(mail.text));
	await dialog.getByTestId('recent-sign-in-confirm').click();
	await expect(dialog).toBeHidden();
	return mail.text;
}
