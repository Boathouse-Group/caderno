import { error, fail, redirect } from '@sveltejs/kit';
import { ORIGIN } from '$app/env/private';
import { getLocale } from '#lib/paraglide/runtime.js';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { getMilestones } from '#lib/server/onboarding/milestones.ts';
import { applyTemplate, TEMPLATES, type TemplateName } from '#lib/server/onboarding/templates.ts';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { NoteError, siteScope, type Scope } from '#lib/server/notes/scope.ts';
import { listFavourites, setFavourite } from '#lib/server/notes/favourites.ts';
import { requestStamp } from '#lib/server/notes/stamp.ts';
import { absolute, childPath, invalidName, siteFailure } from '#lib/server/notes/site.ts';
import {
	createFolder,
	listFolders,
	listNotes,
	recentNotes,
	writeNote
} from '#lib/server/notes/workspace.ts';
import { setTreeOrder } from '#lib/server/notes/order.ts';
import { createItemSchema, favouriteSchema, treeOrderSchema } from '#lib/schemas/notes.ts';
import { currentPath, listPendingShares } from '#lib/server/sharing/sharing.ts';
import { folderHref, noteHref } from '#lib/notes/href.ts';
import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
import { appPaths } from '#lib/paths.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, depends }) => {
	if (!locals.user) redirect(303, appPaths.login);
	depends('app:onboarding', NOTEBOOK_DEPENDENCY);
	const scope = siteScope(locals.user.id);
	// After the layout's stamp, so the page never shows less than the stamp says.
	await requestStamp(locals, locals.user.id);
	const [recent, own, favourites, milestones, pending] = await Promise.all([
		recentNotes(scope, 10),
		// Two at most: enough to tell the assistant's first note from any other.
		listNotes(scope, { sortBy: 'modified', limit: 2, withoutDemo: true }),
		listFavourites(locals.user.id),
		getMilestones(locals.user.id),
		listPendingShares(locals.user.id)
	]);
	const starred = new Set(favourites.map((n) => n.path));
	return {
		/** The person's favourites they can read now, by name. */
		favourites: favourites.map(({ path, updatedAt }) => ({ path, updatedAt })),
		recent: recent.map(({ path, updatedAt, version }) => ({
			path,
			updatedAt,
			version,
			favourite: starred.has(path)
		})),
		/** Folders shared with the person that wait for their answer. */
		pendingShares: pending.length,
		connectorUrl: new URL(appPaths.mcp, ORIGIN).href,
		onboarding: {
			connected: Boolean(milestones?.firstCallAt),
			firstNote: milestones?.firstAgentNotePath ?? null,
			activated: Boolean(milestones?.activatedAt),
			templateUsed: milestones?.templateUsed ?? null,
			/** The notes the person sees besides the Demo folder's, up to two: the onboarding's "has notes". */
			notes: own.map((n) => n.path)
		}
	};
};

/**
 * Refuses a folder that is gone since the page listed it. A shared folder has the path of its
 * place there, so without this an old page makes a folder of the person's own with its name.
 */
async function assertFolderThere(scope: Scope, folder: string): Promise<void> {
	if (!folder) return;
	const path = await currentPath(scope, folder);
	if ((await listFolders(scope)).some((f) => f.path === path)) return;
	throw new NoteError('not_found', (name) => `Folder not found: "${name(folder)}"`);
}

export const actions: Actions = {
	createNote: async ({ request, locals, url }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(createItemSchema));
		if (!form.valid) return invalidName();
		let path = form.data.folder;
		const scope = siteScope(locals.user.id);
		try {
			path = childPath(form.data.folder, form.data.name);
			await assertFolderThere(scope, form.data.folder);
			// Version 0: only a note that does not exist yet.
			const created = await writeNote(scope, path, '', { expectedVersion: 0 });
			path = created.path;
		} catch (err) {
			return siteFailure(err, path, 'creating a note');
		}
		redirect(303, `${absolute(noteHref(path), url)}?edit=1`);
	},

	createFolder: async ({ request, locals, url }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(createItemSchema));
		if (!form.valid) return invalidName();
		let path = form.data.folder;
		const scope = siteScope(locals.user.id);
		try {
			path = childPath(form.data.folder, form.data.name);
			await assertFolderThere(scope, form.data.folder);
			path = (await createFolder(scope, path)).path;
		} catch (err) {
			return siteFailure(err, path, 'creating a folder');
		}
		redirect(303, absolute(folderHref(path), url));
	},

	favourite: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(favouriteSchema));
		if (!form.valid || !form.data.path) return fail(400, { favourite: 'invalid' as const });
		try {
			await setFavourite(locals.user.id, form.data.path, form.data.value);
		} catch (err) {
			// A note the person cannot read answers as if it did not exist.
			if (err instanceof NoteError) return fail(404, { favourite: 'not_found' as const });
			throw err;
		}
		return { favourite: 'saved' as const };
	},

	/** The order of the sidebar's tree, from any page of the notebook view (`SortMenu.svelte`). */
	order: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(treeOrderSchema));
		if (!form.valid || !(form.data.order || form.data.folderPosition))
			return fail(400, { order: 'invalid' as const });
		await setTreeOrder(locals.user.id, form.data);
		return { order: 'saved' as const };
	},

	template: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const name = (await request.formData()).get('template');
		if (!TEMPLATES.includes(name as TemplateName)) return fail(400, { template: 'unknown' });
		let applied;
		try {
			applied = await applyTemplate(locals.user.id, name as TemplateName, getLocale());
		} catch (err) {
			noticeWhenSuspended(err);
			if (err instanceof NoteError && err.code === 'busy') {
				return fail(503, { template: 'busy' as const });
			}
			throw err;
		}
		const { created, storageFull } = applied;
		if (storageFull) return fail(403, { template: 'storage_full' as const });
		// Open the template's index note: named like its folder, or index.md.
		const isIndex = (p: string) => {
			const [folder, file, ...rest] = p.split('/');
			const name = file?.replace(/\.md$/i, '');
			return rest.length === 0 && (name === folder || name === 'index');
		};
		const index = created.find(isIndex);
		redirect(303, index ? noteHref(index) : appPaths.notes);
	}
};
