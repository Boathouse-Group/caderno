import { acceptShare, createShare, type NewShare } from '#lib/server/sharing/sharing.ts';

/** Shares a folder and, when the address has an account, accepts it as the recipient would. */
export async function shareAccepted(input: NewShare): ReturnType<typeof createShare> {
	const created = await createShare(input);
	if (created.share.granteeId) {
		const mountName = await acceptShare(created.share.granteeId, created.share.id);
		return {
			...created,
			share: { ...created.share, status: 'accepted', mountName }
		};
	}
	return created;
}
