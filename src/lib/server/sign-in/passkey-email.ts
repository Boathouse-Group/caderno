import { NAME_CONTROL_CHARACTERS, PASSKEY_NAME_MAX } from '#lib/schemas/settings.ts';
import { sendFlowEmail } from '#lib/server/emails/engine.ts';
import { formatDateTime, text } from '#lib/server/emails/send.ts';
import { logger } from '#lib/server/logger.ts';

/** The passkey Better Auth stored, as its registration route answers it. */
interface AddedPasskey {
	id: string;
	userId: string;
	name: string | null;
	createdAt: Date;
}

/**
 * A passkey name as one short line of the email: control characters and line or paragraph
 * separators become spaces, runs of whitespace one space, and a long name is cut with an
 * ellipsis. Null when nothing is left.
 */
export function passkeyNameForEmail(name: string): string | null {
	const line = name
		.replace(new RegExp(NAME_CONTROL_CHARACTERS, 'gu'), ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (!line) return null;
	const characters = [...line];
	if (characters.length <= PASSKEY_NAME_MAX) return line;
	return `${characters
		.slice(0, PASSKEY_NAME_MAX - 1)
		.join('')
		.trimEnd()}…`;
}

/** The new passkey in the registration route's answer, or null for a refusal. */
export function addedPasskey(returned: unknown): AddedPasskey | null {
	const r = returned as Record<string, unknown> | null | undefined;
	if (!r || typeof r !== 'object' || r instanceof Error) return null;
	if (typeof r.id !== 'string' || typeof r.userId !== 'string') return null;
	const created = new Date(r.createdAt as string | Date);
	return {
		id: r.id,
		userId: r.userId,
		name: typeof r.name === 'string' ? passkeyNameForEmail(r.name) : null,
		createdAt: Number.isNaN(created.getTime()) ? new Date() : created
	};
}

/**
 * Tells the account's email that a passkey was added: a service email (P1), once per passkey,
 * with its name and the time. It goes in the background, so the registration's answer does not
 * wait for the mail server; a failed send is logged and recorded and leaves the passkey as it is.
 */
export function notifyPasskeyAdded(returned: unknown): Promise<boolean> | null {
	const added = addedPasskey(returned);
	if (!added) return null;
	const sending = sendFlowEmail(added.userId, 'P1', {
		key: `P1:${added.id}`,
		params: (locale) => ({
			name: added.name ?? text('settings_passkey_unnamed', {}, locale),
			when: formatDateTime(added.createdAt, locale)
		})
	}).catch((err: unknown) => {
		logger.error({ err }, 'passkey email not sent');
		return false;
	});
	return sending;
}
