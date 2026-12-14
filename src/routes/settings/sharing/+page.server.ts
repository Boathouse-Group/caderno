import { error, fail } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import {
	leaveShare,
	listMounts,
	listPendingShares,
	listSharesByOwner,
	revokeShare,
	ShareError
} from '#lib/server/sharing/sharing.ts';
import { siteMountPath } from '#lib/notes/mount-path.ts';
import { shareIdSchema } from '#lib/schemas/settings.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * What is already shared: the folders the person shares, and the folders shared with them.
 * A folder is shared from its own page in the notebook.
 */
export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const [shares, mounts, pending] = await Promise.all([
		listSharesByOwner(locals.user.id),
		listMounts(locals.user.id),
		listPendingShares(locals.user.id)
	]);
	return {
		shares,
		pending: pending.map(({ id, folderName, ownerName, access }) => ({
			id,
			folderName,
			ownerName,
			access
		})),
		// The team space has its own page (/settings/team).
		received: mounts
			.filter((mt) => mt.kind === 'share')
			.map((mt) => ({
				shareId: mt.shareId,
				mount: mt.mount,
				path: siteMountPath(mt),
				ownerName: mt.ownerName,
				access: mt.access
			}))
	};
};

export const actions: Actions = {
	revoke: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(shareIdSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await revokeShare(locals.user.id, form.data.id);
		} catch (err) {
			if (err instanceof ShareError) error(404, 'not_found');
			throw err;
		}
		return { form };
	},

	/** The recipient removes a folder shared with them, as on "Shared with me". */
	leave: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(shareIdSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await leaveShare(locals.user.id, form.data.id);
		} catch (err) {
			if (err instanceof ShareError) error(404, 'not_found');
			throw err;
		}
		return { form };
	}
};
