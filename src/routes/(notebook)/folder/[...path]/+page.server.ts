import { error, fail, redirect } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { ORIGIN } from '$app/env/private';
import { folderHref, noteHref } from '#lib/notes/href.ts';
import { moveWarningKey } from '#lib/notes/folder-move.ts';
import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
import { isSkillsFolder, NEW_SKILL_FORM, SKILLS_FOLDER } from '#lib/notes/skills.ts';
import { moveFolderSchema } from '#lib/schemas/notes.ts';
import { folderFlagSchema, folderSkillSchema, newShareSchema } from '#lib/schemas/settings.ts';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { skillsFolder, skillTemplate } from '#lib/server/skills/skills.ts';
import { sendShareInvitationEmail } from '#lib/server/emails.ts';
import { logger } from '#lib/server/logger.ts';
import { setFolderFlagsById, writeNote } from '#lib/server/notes/service.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import { sendSharePendingEmail } from '#lib/server/sharing/emails.ts';
import { createShare, currentPath, ShareError } from '#lib/server/sharing/sharing.ts';
import { isWithin, NoteError, parentFolder, siteScope } from '#lib/server/notes/scope.ts';
import { requestStamp } from '#lib/server/notes/stamp.ts';
import {
	absolute,
	childPath,
	creatableChoices,
	creatableFolders,
	sharedFolder,
	siteFailure
} from '#lib/server/notes/site.ts';
import {
	binOf,
	deleteFolder,
	folderMoveWarnings,
	listFolders,
	listNotes,
	mountOf,
	renameFolder
} from '#lib/server/notes/workspace.ts';
import type { NoteActionError } from '#lib/notes/actions.ts';
import { appPaths } from '#lib/paths.ts';
import type { Actions, PageServerLoad } from './$types';

function folderPath(raw: string): string {
	return raw.replace(/\/+$/, '');
}

export type ShareMessage =
	| { kind: 'shared'; email: string; hasAccount: boolean; notified: boolean }
	| { kind: 'limit'; max: number }
	| { kind: 'limited' };

/**
 * What a refused or unconfirmed move gives back, so the form shows the same choice again: a
 * refusal (`error`), or warnings to confirm for that place (`confirm`, see `moveWarningKey`).
 */
export interface MoveFailure {
	error?: NoteActionError;
	move: { name: string; parent: string; confirm?: string };
}

/** A folder of the workspace: its sub-folders and its notes, newest first. */
export const load: PageServerLoad = async ({ params, locals, url, depends }) => {
	if (!locals.user) redirect(303, appPaths.login);
	depends(NOTEBOOK_DEPENDENCY);
	const scope = siteScope(locals.user.id);
	const path = folderPath(params.path);
	// After the layout's stamp, so the page never shows less than the stamp says.
	await requestStamp(locals, locals.user.id);
	const folders = await listFolders(scope);
	const here = folders.find((f) => f.path === path);
	// The root Skills folder is always there, with the built-in skills, before it holds a note.
	const skillsRoot = path === SKILLS_FOLDER;
	if (!here && !skillsRoot) {
		const now = await currentPath(scope, path);
		if (folders.some((f) => f.path === now)) redirect(303, folderHref(now));
		error(404, 'not_found');
	}
	const notes = here
		? await listNotes(scope, { folder: path, sortBy: 'modified', limit: 500 })
		: [];
	const targets = creatableFolders(folders);
	const canCreate = targets.includes(path);
	const skills = skillsRoot ? await skillsFolder(scope) : null;
	/** The folder can be renamed, moved and deleted: never the root of a share or of a team space. */
	const canChange = canCreate && path !== here?.shared?.root;
	// A folder moves inside its own notebook, or inside its mount, and never into itself.
	const mountRoot = here?.shared?.root ?? null;
	const sharedFolders = new Set(folders.filter((f) => f.shared).map((f) => f.path));
	const moveParents = canChange
		? [
				...(mountRoot ? [] : ['']),
				...targets.filter(
					(t) => (mountRoot ? isWithin(t, mountRoot) : !sharedFolders.has(t)) && !isWithin(t, path)
				)
			]
		: [];
	return {
		path,
		shared: here?.shared ?? null,
		/** One's own folder: its marks and its sharing are changed here. */
		own:
			!here || here.shared
				? null
				: {
						id: here.id,
						ownPrivate: here.ownPrivate,
						ownProtected: here.ownProtected,
						isPrivate: here.isPrivate,
						isProtected: here.isProtected
					},
		/** Only one's own folders are shared, never a private one, and never a share again. */
		canShare: !!here && !here.shared && !here.isPrivate,
		/*
		 * Not at the top of the data: superForm rebinds a form it finds there whenever the page
		 * updates, and the view's refresh would clear an address being typed.
		 */
		share: {
			form: await superValidate(
				{ folderId: here && !here.shared ? here.id : '', email: '', access: 'read' },
				zod4(newShareSchema),
				{ errors: false }
			)
		},
		/** A skills folder of one's own notebook: a new skill is created here from its form. */
		newSkill:
			isSkillsFolder(path) && !here?.shared && (skillsRoot || canCreate)
				? {
						form: await superValidate({ title: '', description: '' }, zod4(folderSkillSchema), {
							id: NEW_SKILL_FORM,
							errors: false
						})
					}
				: null,
		/**
		 * The root Skills folder: the built-in skills without a copy, listed with the notes, and
		 * which notes are copies of a built-in skill. Built-in skills are never notes.
		 */
		skills: skills && {
			builtIn: skills.builtIn.map(({ name, description }) => ({ name, description })),
			copies: Object.fromEntries(
				skills.copies.map(({ path, name, newerDefault }) => [path, { name, newerDefault }])
			)
		},
		/** `?share` opens the share form in the page, for browsers without scripts. */
		shareInPage: url.searchParams.has('share'),
		/** Notes and folders can be added here. */
		canCreate,
		canChange,
		targets: creatableChoices(folders),
		/** Where the folder can move ('' is the top of the notebook), and what each place changes for others. */
		moveParents,
		moveWarnings: canChange ? await folderMoveWarnings(scope, path, moveParents) : {},
		/** `?move` opens the rename or move form in the page, for browsers without scripts. */
		moveInPage: url.searchParams.has('move'),
		subfolders: folders
			.filter((f) => f.path.startsWith(`${path}/`) && !f.path.slice(path.length + 1).includes('/'))
			.map((f) => ({ path: f.path, shared: sharedFolder(f) })),
		notes: notes
			.filter((n) => !n.path.slice(path.length + 1).includes('/'))
			.map(({ path, updatedAt }) => ({ path, updatedAt }))
	};
};

export const actions: Actions = {
	/**
	 * Creates a skill in this skills folder of one's own notebook, as a note from the template,
	 * and opens it. The root Skills folder takes it before it exists: the write creates it.
	 */
	createSkill: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const path = folderPath(params.path);
		const scope = siteScope(locals.user.id);
		const inMount = await mountOf(scope, path).catch((err: unknown) => {
			if (err instanceof NoteError) error(404, 'not_found');
			throw err;
		});
		if (!isSkillsFolder(path) || inMount) error(404, 'not_found');
		const form = await superValidate(request, zod4(folderSkillSchema), { id: NEW_SKILL_FORM });
		if (!form.valid) return fail(400, { form });
		const { title, description } = form.data;
		const notePath = `${path}/${title}.md`;
		try {
			await writeNote(scope, notePath, skillTemplate(title, description), {
				expectedVersion: 0
			});
		} catch (err) {
			noticeWhenSuspended(err);
			if (
				err instanceof NoteError &&
				(err.code === 'conflict' ||
					err.code === 'invalid_path' ||
					err.code === 'limit' ||
					err.code === 'storage_full' ||
					err.code === 'busy')
			) {
				const why = err.reason === 'dot_name' || err.reason === 'invisible' ? err.reason : err.code;
				return setError(form, 'title', why, err.code === 'busy' ? { status: 503 } : undefined);
			}
			throw err;
		}
		redirect(303, noteHref(notePath));
	},

	/** Marks one's own folder private or protected, or removes the mark. */
	flag: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(folderFlagSchema));
		if (!form.valid) return fail(400, { form });
		const { folderId, flag, value } = form.data;
		const mark = flag === 'private' ? { isPrivate: value } : { isProtected: value };
		let found;
		try {
			found = await setFolderFlagsById(locals.user.id, folderId, mark);
		} catch (err) {
			const failure = siteFailure(err, folderPath(params.path), 'marking a folder');
			return fail(failure.status, { markError: failure.data.error });
		}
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
			noticeWhenSuspended(err);
			if (err instanceof RateLimitError) {
				return message<ShareMessage>(form, { kind: 'limited' }, { status: 429 });
			}
			if (err instanceof LimitError) {
				return message(form, { kind: 'limit', max: err.max }, { status: 403 });
			}
			// Another change of the folders took too long: nothing changed, try again.
			if (err instanceof NoteError && err.code === 'busy') {
				return setError(form, 'folderId', 'busy', { status: 503 });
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

	/**
	 * Renames the folder or moves it into another folder. A move that changes who sees the
	 * folder goes through only once the person confirmed the warnings for that place: the
	 * form posts the warnings it showed, and a mismatch shows them again.
	 */
	rename: async ({ request, params, locals, url }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(moveFolderSchema));
		const move = { name: form.data.name, parent: form.data.parent };
		if (!form.valid) return fail(400, { error: { code: 'name' }, move } satisfies MoveFailure);
		const scope = siteScope(locals.user.id);
		const path = folderPath(params.path);
		let renamed;
		try {
			const to = childPath(form.data.parent, form.data.name);
			if (parentFolder(path) !== form.data.parent) {
				const warnings = await folderMoveWarnings(scope, path, [form.data.parent]);
				const confirm = moveWarningKey(warnings[form.data.parent]);
				if (confirm !== '' && confirm !== form.data.confirm) {
					return fail(409, { move: { ...move, confirm } } satisfies MoveFailure);
				}
			}
			renamed = await renameFolder(scope, path, to);
		} catch (err) {
			const failure = siteFailure(err, path, 'moving a folder');
			return fail(failure.status, { ...failure.data, move } satisfies MoveFailure);
		}
		const query = new URLSearchParams({
			moved: String(renamed.moved),
			links: String(renamed.updatedLinks.length)
		});
		if (parentFolder(renamed.from) !== parentFolder(renamed.to)) query.set('place', '1');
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
			count: String(deleted.deleted.length),
			bin
		});
		redirect(303, `${appPaths.notes}?${query}`);
	}
};
