import type { Locator, Page } from '@playwright/test';

const VERIFY = '/api/auth/passkey/verify-authentication';

export interface VirtualAuthenticator {
	/** Turns the simulated touch of the authenticator on or off. */
	presence(enabled: boolean): Promise<void>;
	/**
	 * Clicks the passkey button with the touch on, and turns it off again once the button's
	 * passkey has reached the server, so the email field's next conditional request waits.
	 */
	press(button: Locator): Promise<void>;
}

/**
 * Chrome's virtual WebAuthn authenticator: a platform authenticator that holds discoverable
 * credentials and always verifies the user.
 *
 * With its presence simulated, Chrome answers a conditional request (the email field's autofill)
 * at once with a passkey it holds, as if the person had picked it in the suggestions; without an
 * authenticator, or with one and its presence simulated but no passkey, it ends the request at
 * once. A real browser keeps the request waiting for the person. So the sign-in page is opened
 * with the presence off, and the touch is given only for the passkey button.
 */
export async function addVirtualAuthenticator(page: Page): Promise<VirtualAuthenticator> {
	const cdp = await page.context().newCDPSession(page);
	await cdp.send('WebAuthn.enable');
	const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
		options: {
			protocol: 'ctap2',
			transport: 'internal',
			hasResidentKey: true,
			hasUserVerification: true,
			isUserVerified: true,
			automaticPresenceSimulation: true
		}
	});
	const presence = async (enabled: boolean) => {
		await cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled });
	};
	return {
		presence,
		async press(button) {
			await presence(true);
			const verified = page.waitForResponse((r) => new URL(r.url()).pathname === VERIFY);
			await button.click();
			await verified;
			await presence(false);
		}
	};
}
