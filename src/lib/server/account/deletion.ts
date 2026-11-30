import { PUBLIC_APP_NAME } from '$app/env/public';
import { SUPPORT_EMAIL } from '$app/env/private';
import { m } from '#lib/paraglide/messages.js';
import { db } from '#lib/server/db/index.ts';
import { layout } from '#lib/server/emails.ts';
import { formatDateTime, type Locale } from '#lib/server/emails/send.ts';
import { logger } from '#lib/server/logger.ts';
import { cancelStripeAfterDeletion } from '#lib/server/billing/subscription.ts';
import { sendMail } from '#lib/server/mail.ts';
import {
	AccountDeletionError,
	deleteAccount,
	planAccountDeletion,
	type AccountDeletionPlan,
	type RefusalCode
} from '../../../../scripts/account-deletion.ts';

/**
 * A person deleting their own account in the settings, with the operator script's deletion
 * (scripts/account-deletion.ts): the same transaction and the same refusals.
 */

/** Why the settings cannot delete the account: the script's refusals, or two accounts share the email. */
export type OwnDeletionRefusal = RefusalCode | 'ambiguous';

/** What the deletion page shows before the last step: counts only, and what stops it. */
export interface OwnDeletionPreview {
	notes: number;
	folders: number;
	connections: number;
	/** Folders other people accepted, which go for them too. */
	sharedFolders: number;
	/** Rows of a team's audit log that name the person, kept for the team's admins. */
	teamEvents: number;
	refusals: OwnDeletionRefusal[];
}

function preview(plan: AccountDeletionPlan): OwnDeletionPreview {
	return {
		notes: plan.deletes.notes + plan.deletes.notesInBin,
		folders: plan.deletes.folders,
		connections: plan.deletes.connections,
		sharedFolders: plan.deletes.sharedFolders,
		teamEvents: plan.keeps.teamEvents,
		refusals: plan.refusals.map((r) => r.code)
	};
}

export async function ownDeletionPreview(person: {
	id: string;
	email: string;
}): Promise<OwnDeletionPreview> {
	try {
		const plan = await planAccountDeletion(db.$client, person.email);
		if (plan.account.id !== person.id) throw new AccountDeletionError('ambiguous', 'other account');
		return preview(plan);
	} catch (err) {
		if (!(err instanceof AccountDeletionError) || err.code !== 'ambiguous') throw err;
		return {
			notes: 0,
			folders: 0,
			connections: 0,
			sharedFolders: 0,
			teamEvents: 0,
			refusals: ['ambiguous']
		};
	}
}

export class OwnDeletionRefused extends Error {
	constructor(
		readonly code: 'email_mismatch' | 'not_found' | OwnDeletionRefusal,
		/** Every case the deletion refused, for the page to list. */
		readonly refusals: OwnDeletionRefusal[] = []
	) {
		super(`account deletion refused: ${code}`);
	}
}

/**
 * Deletes the signed-in person's account and everything in it, or throws `OwnDeletionRefused`
 * with nothing changed. `typedEmail` is their confirmation: it must be the account's email.
 * The admin log gets a row with counts only, no actor and no account id.
 */
export async function deleteOwnAccount(
	person: { id: string; email: string },
	typedEmail: string
): Promise<AccountDeletionPlan> {
	if (typedEmail.trim().toLowerCase() !== person.email.trim().toLowerCase()) {
		throw new OwnDeletionRefused('email_mismatch');
	}
	let deleted: AccountDeletionPlan;
	try {
		deleted = await deleteAccount(db.$client, person.email, {
			actor: { actorId: null, by: 'owner' },
			record: async (tx, plan) => {
				// The email finds exactly one account; it must be the one signed in.
				if (plan.account.id !== person.id) {
					throw new AccountDeletionError('ambiguous', 'another account has the email');
				}
				await tx`insert into admin_action (actor_id, action, target_user_id, details)
					values (null, 'account_deleted', null, ${JSON.stringify({
						by: 'owner',
						deletedAccount: true,
						notes: plan.deletes.notes + plan.deletes.notesInBin,
						connections: plan.deletes.connections
					})}::jsonb)`;
			}
		});
	} catch (err) {
		if (!(err instanceof AccountDeletionError)) throw err;
		if (err.code === 'refused' && err.plan?.refusals.length) {
			const codes = err.plan.refusals.map((r) => r.code);
			throw new OwnDeletionRefused(codes[0], codes);
		}
		if (err.code === 'ambiguous') throw new OwnDeletionRefused('ambiguous', ['ambiguous']);
		throw new OwnDeletionRefused('not_found');
	}
	await cancelStripeAfterDeletion(deleted.stripeSubscriptions);
	return deleted;
}

/** The service email that confirms the deletion to the address the account had. */
export function accountDeletedEmail(at: Date, locale: Locale) {
	const app = PUBLIC_APP_NAME;
	const options = { locale };
	const subject = m.email_account_deleted_subject({ app }, options);
	const title = m.email_account_deleted_title({}, options);
	const lines = [
		m.email_account_deleted_body({ app, when: formatDateTime(at, locale) }, options),
		m.email_account_deleted_access({}, options)
	];
	if (SUPPORT_EMAIL) lines.push(m.email_account_deleted_not_you({ email: SUPPORT_EMAIL }, options));
	const signature = m.email_signature({ app }, options);
	return {
		subject,
		text: `${title}\n\n${lines.join('\n\n')}\n\n${signature}\n`,
		html: layout(title, lines, null, { locale, signature })
	};
}

/**
 * Sends the confirmation. The account is already gone, so nothing records it per person: a
 * failed send is logged and kept as a send failure, and the deletion stands.
 */
export async function sendAccountDeletedEmail(
	to: string,
	locale: Locale,
	at = new Date()
): Promise<boolean> {
	try {
		await sendMail({ kind: 'account-deleted', to, ...accountDeletedEmail(at, locale) });
		return true;
	} catch (err) {
		logger.error({ err }, 'account deletion email not sent');
		return false;
	}
}
