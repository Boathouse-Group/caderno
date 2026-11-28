import { sendFlowEmail, text } from '#lib/server/emails/send.ts';
import type { Share } from './sharing.ts';

/**
 * S1, a service email: a folder shared with someone who has an account waits for their
 * answer. Once per share and moment it was made, so a share made again sends it again.
 */
export function sendSharePendingEmail(
	s: Pick<Share, 'id' | 'granteeId' | 'access' | 'createdAt'>,
	ownerName: string,
	folderName: string
): Promise<boolean> {
	if (!s.granteeId) return Promise.resolve(false);
	return sendFlowEmail(s.granteeId, 'S1', {
		key: `S1:${s.id}:${s.createdAt.toISOString()}`,
		params: (locale) => ({
			owner: ownerName,
			folder: folderName,
			access: text(
				s.access === 'write' ? 'email_s1_access_write' : 'email_s1_access_read',
				{},
				locale
			)
		})
	});
}
