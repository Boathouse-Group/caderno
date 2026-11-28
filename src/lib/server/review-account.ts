import { REVIEW_ACCOUNT_EMAIL, REVIEW_ACCOUNT_PASSWORD } from '$app/env/private';
import { logger } from '#lib/server/logger.ts';

/**
 * The directory reviewers (Claude, ChatGPT) test with an account of ours and cannot use
 * magic links. With both variables set, that one email signs in with a password; every
 * other account keeps the magic link. Off when the variables are unset.
 */
export const reviewAccountEmail = REVIEW_ACCOUNT_EMAIL?.trim().toLowerCase() || null;
export const reviewAccountEnabled = Boolean(reviewAccountEmail && REVIEW_ACCOUNT_PASSWORD);

export function isReviewAccount(email: unknown): boolean {
	return (
		reviewAccountEnabled &&
		typeof email === 'string' &&
		email.trim().toLowerCase() === reviewAccountEmail
	);
}

/** Creates the review account, or sets its password to the configured one. */
export async function ensureReviewAccount(): Promise<void> {
	if (!reviewAccountEnabled || !reviewAccountEmail || !REVIEW_ACCOUNT_PASSWORD) return;
	// Imported here: auth.ts reads the configuration above.
	const { auth } = await import('#lib/server/auth.ts');
	const ctx = await auth.$context;
	const hash = await ctx.password.hash(REVIEW_ACCOUNT_PASSWORD);
	const found = await ctx.internalAdapter.findUserByEmail(reviewAccountEmail, {
		includeAccounts: true
	});
	const user =
		found?.user ??
		(await ctx.internalAdapter.createUser(
			{
				email: reviewAccountEmail,
				name: 'Review account',
				emailVerified: true
			},
			{ method: 'admin' }
		));
	if (found?.accounts.some((a) => a.providerId === 'credential')) {
		await ctx.internalAdapter.updatePassword(user.id, hash);
	} else {
		await ctx.internalAdapter.linkAccount({
			userId: user.id,
			providerId: 'credential',
			accountId: user.id,
			password: hash
		});
	}
	logger.warn('Review account enabled: one configured email can sign in with a password.');
}
