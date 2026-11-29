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

/** The new passkey in the registration route's answer, or null for a refusal. */
export function addedPasskey(returned: unknown): AddedPasskey | null {
	const r = returned as Record<string, unknown> | null | undefined;
	if (!r || typeof r !== 'object' || r instanceof Error) return null;
	if (typeof r.id !== 'string' || typeof r.userId !== 'string') return null;
	const created = new Date(r.createdAt as string | Date);
	return {
		id: r.id,
		userId: r.userId,
		name: typeof r.name === 'string' && r.name.trim() ? r.name.trim() : null,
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
