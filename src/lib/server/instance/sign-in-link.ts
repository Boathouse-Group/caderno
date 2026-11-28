import { randomUUID } from 'node:crypto';

/** Sign-in links requested by signInLinkFor, by capture id, until the sender hands them over. */
const captured = new Map<string, string | null>();

/**
 * Asks Better Auth for a magic link and returns it instead of sending it. The setup wizard
 * signs the first admin in with it: the setup code already proved who is at the keyboard,
 * and email may not work yet.
 */
export async function signInLinkFor(
	input: { email: string; name: string; callbackURL: string },
	headers: Headers
): Promise<string> {
	// Imported here: auth.ts imports this module for the sender.
	const { auth } = await import('#lib/server/auth.ts');
	const id = randomUUID();
	captured.set(id, null);
	try {
		await auth.api.signInMagicLink({
			body: {
				email: input.email,
				name: input.name,
				callbackURL: input.callbackURL,
				newUserCallbackURL: input.callbackURL,
				metadata: { capture: id }
			},
			headers
		});
		const url = captured.get(id);
		if (!url) throw new Error('Better Auth did not produce a sign-in link');
		return url;
	} finally {
		captured.delete(id);
	}
}

/**
 * Called by the magic-link sender. Keeps the link and returns true when signInLinkFor asked
 * for it; an unknown capture id (anyone can send metadata) is ignored.
 */
export function captureSignInLink(metadata: unknown, url: string): boolean {
	const id =
		metadata && typeof metadata === 'object' ? (metadata as { capture?: unknown }).capture : null;
	if (typeof id !== 'string' || !captured.has(id)) return false;
	captured.set(id, url);
	return true;
}
