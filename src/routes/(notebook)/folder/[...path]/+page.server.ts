import { error, fail, redirect } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { ORIGIN } from '$app/env/private';
import { folderHref } from '#lib/notes/href.ts';
import { renameFolderSchema } from '#lib/schemas/notes.ts';
import { folderFlagSchema, newShareSchema } from '#lib/schemas/settings.ts';
import { sendShareInvitationEmail } from '#lib/server/emails.ts';
import { logger } from '#lib/server/logger.ts';
import { setFolderFlagsById } from '#lib/server/notes/service.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import { sendSharePendingEmail } from '#lib/server/sharing/emails.ts';
import { createShare, ShareError } from '#lib/server/sharing/sharing.ts';
import { parentFolder, siteScope } from '#lib/server/notes/scope.ts';
import {
	absolute,
	childPath,
	creatableFolders,
	invalidName,
	siteFailure
} from '#lib/server/notes/site.ts';
import {
	binOf,
	deleteFolder,
	listFolders,
	listNotes,
	renameFolder
} from '#lib/server/notes/workspace.ts';
import { appPaths } from '#lib/paths.ts';
import type { Actions, PageServerLoad } from './$types';

function folderPath(raw: string): string {
	return raw.replace(/\/+$/, '');
}

export type ShareMessage =
	| { kind: 'shared'; email: string; hasAccount: boolean; notified: boolean }
	| { kind: 'limit'; max: number }
	| { kind: 'limited' };

/** A folder of the workspace: its sub-folders and its notes, newest first. */
export const load: PageServerLoad = async ({ params, locals, url }) => {
	if (!locals.user) redirect(303, appPaths.login);
	const scope = siteScope(locals.user.id);
	const path = folderPath(params.path);
	const folders = await listFolders(scope);
	const here = folders.find((f) => f.path === path);
	if (!here) error(404, 'not_found');
	const notes = await listNotes(scope, { folder: path, sortBy: 'modified', limit: 500 });
	const targets = creatableFolders(folders);
	const canCreate = targets.includes(path);
	return {
		path,
		shared: here.shared ?? null,
		/** One's own folder: its marks and its sharing are changed here. */
		own: here.shared
			? null
			: {
					id: here.id,
					ownPrivate: here.ownPrivate,
					ownProtected: here.ownProtected,
					isPrivate: here.isPrivate,
					isProtected: here.isProtected
				},
		/** Only one's own folders are shared, never a private one, and never a share again. */
		canShare: !here.shared && !here.isPrivate,
		shareForm: await superValidate(
			{ folderId: here.shared ? '' : here.id, email: '', access: 'read' },
			zod4(newShareSchema),
			{ errors: false }
		),
		/** `?share` opens the share form in the page, for browsers without scripts. */
		shareInPage: url.searchParams.has('share'),
		/** Notes and folders can be added here. */
		canCreate,
		/** The folder can be renamed and deleted: never the root of a share or of a team space. */
		canChange: canCreate && !(here.shared && !path.includes('/')),
		targets,
		subfolders: folders
			.filter((f) => f.path.startsWith(`${path}/`) && !f.path.slice(path.length + 1).includes('/'))
			.map((f) => f.path),
		notes: notes
			.filter((n) => !n.path.slice(path.length + 1).includes('/'))
			.map(({ path, updatedAt }) => ({ path, updatedAt }))
	};
};

export const actions: Actions = {
	/** Marks one's own folder private or protected, or removes the mark. */
	flag: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(folderFlagSchema));
		if (!form.valid) return fail(400, { form });
		const { folderId, flag, value } = form.data;
		const found = await setFolderFlagsById(
			locals.user.id,
			folderId,
			flag === 'private' ? { isPrivate: value } : { isProtected: value }
		);
		if (!found) error(404, 'not_found');
		return { form };
	},

	/** Shares one's own folder with an email: the share waits for the person's answer. */
	share: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(newShareSchema));
		if (!form.valid) return fail(400, { form });
		try {
			// Each share emails the address: a few per owner and address (a revoke and a share
			// again send it again), and a bounded number per owner.
			await enforce([
				['share_owner', locals.user.id],
				['share_pair', `${locals.user.id}:${form.data.email.trim()}`]
			]);
			const { share, granteeExists, notify } = await createShare({
				ownerId: locals.user.id,
				folderId: form.data.folderId,
				email: form.data.email,
				access: form.data.access
			});
			const folders = await listFolders(siteScope(locals.user.id));
			const folderName =
				folders
					.find((f) => f.id === share.folderId && !f.shared)
					?.path.split('/')
					.at(-1) ?? '';
			const ownerName = locals.user.name || locals.user.email;
			// Within the quiet period after a decline the share waits without an email.
			if (notify && share.granteeId) {
				await sendSharePendingEmail(share, ownerName, folderName).catch((err: unknown) =>
					logger.error({ err }, 'share email failed')
				);
			} else if (notify) {
				await sendShareInvitationEmail({
					to: share.granteeEmail,
					ownerName,
					folderName,
					access: share.access,
					url: new URL(appPaths.login, ORIGIN).href
				}).catch((err: unknown) => logger.error({ err }, 'share invitation email failed'));
			}
			return message<ShareMessage>(form, {
				kind: 'shared',
				email: share.granteeEmail,
				hasAccount: granteeExists,
				notified: notify
			});
		} catch (err) {
			if (err instanceof RateLimitError) {
				return message<ShareMessage>(form, { kind: 'limited' }, { status: 429 });
			}
			if (err instanceof LimitError) {
				return message(form, { kind: 'limit', max: err.max }, { status: 403 });
			}
			if (err instanceof ShareError) {
				return setError(
					form,
					err.code === 'self' || err.code === 'address' ? 'email' : 'folderId',
					err.code
				);
			}
			throw err;
		}
	},

	rename: async ({ request, params, locals, url }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(renameFolderSchema));
		if (!form.valid) return invalidName();
		const path = folderPath(params.path);
		let renamed;
		try {
			renamed = await renameFolder(
				siteScope(locals.user.id),
				path,
				childPath(parentFolder(path), form.data.name)
			);
		} catch (err) {
			return siteFailure(err, path, 'renaming a folder');
		}
		const query = new URLSearchParams({
			moved: String(renamed.moved),
			links: String(renamed.updatedLinks.length)
		});
		redirect(303, `${absolute(folderHref(renamed.to), url)}?${query}`);
	},

	delete: async ({ params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const scope = siteScope(locals.user.id);
		const path = folderPath(params.path);
		let deleted;
		let bin: 'own' | 'share' | 'team';
		try {
			bin = await binOf(scope, path);
			deleted = await deleteFolder(scope, path);
		} catch (err) {
			return siteFailure(err, path, 'deleting a folder');
		}
		const query = new URLSearchParams({
			deletedFolder: deleted.path.split('/').at(-1) ?? deleted.path,
			count: String(deleted.deleted),
			bin
		});
		redirect(303, `${appPaths.notes}?${query}`);
	}
};
