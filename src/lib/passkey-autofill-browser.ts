import {
	browserSupportsWebAuthnAutofill,
	startAuthentication,
	WebAuthnAbortService,
	type AuthenticationResponseJSON,
	type PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/browser';
import { authClient } from '#lib/auth-client.ts';
import { createPasskeyAutofill, type PasskeyAutofill } from '#lib/passkey-autofill.ts';

/** Signs of a person on the page: moving or pressing anything, or the page shown again. */
const PERSON_EVENTS = ['pointermove', 'pointerdown', 'keydown', 'focusin'] as const;

function onPerson(callback: () => void): () => void {
	const fire = () => {
		cancel();
		callback();
	};
	const shown = () => {
		if (document.visibilityState === 'visible') fire();
	};
	const cancel = () => {
		for (const name of PERSON_EVENTS) document.removeEventListener(name, fire);
		document.removeEventListener('visibilitychange', shown);
		window.removeEventListener('focus', fire);
	};
	for (const name of PERSON_EVENTS) document.addEventListener(name, fire, { passive: true });
	document.addEventListener('visibilitychange', shown);
	window.addEventListener('focus', fire);
	return cancel;
}

/**
 * The email field's passkey suggestions, through Better Auth's passkey routes. The ceremony is
 * run here instead of through `authClient.signIn.passkey`, so a stop can wait for the request
 * for options to end before the explicit button asks for its own challenge.
 */
export function passkeyAutofill(handlers: {
	onSignedIn(): void;
	onFailed(): void;
}): PasskeyAutofill {
	return createPasskeyAutofill<PublicKeyCredentialRequestOptionsJSON, AuthenticationResponseJSON>({
		supported: browserSupportsWebAuthnAutofill,
		async requestOptions() {
			const { data } = await authClient.$fetch<PublicKeyCredentialRequestOptionsJSON>(
				'/passkey/generate-authenticate-options',
				{ method: 'GET', throw: false }
			);
			return data ?? null;
		},
		ceremony: (optionsJSON) => startAuthentication({ optionsJSON, useBrowserAutofill: true }),
		cancelCeremony: () => WebAuthnAbortService.cancelCeremony(),
		async verify(credential) {
			// The plugin's own client leaves the extension results out of the body too.
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			const { clientExtensionResults, ...response } = credential;
			const { data, error } = await authClient.$fetch<{ session: unknown }>(
				'/passkey/verify-authentication',
				{
					method: 'POST',
					body: { response },
					throw: false
				}
			);
			return !error && !!data;
		},
		onSignedIn: () => handlers.onSignedIn(),
		onFailed: () => handlers.onFailed(),
		onPerson,
		now: () => Date.now(),
		setTimer: (callback, ms) => setTimeout(callback, ms),
		clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>)
	});
}
