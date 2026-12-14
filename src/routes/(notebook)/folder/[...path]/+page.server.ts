import { error, fail, redirect } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { ORIGIN } from '$app/env/private';
import { folderHref, noteHref } from '#lib/notes/href.ts';
import type { HeldShare } from '#lib/notes/folder-move.ts';
import { heldWarningsKey, moveWarningKey } from '#lib/server/notes/warning-key.ts';
import { byName } from '#lib/notes/order.ts';
import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
import { isSkillsFolder, NEW_SKILL_FORM, SKILLS_FOLDER } from '#lib/notes/skills.ts';
import { folderName } from '#lib/notes/mount-path.ts';
import { deleteFolderSchema, moveFolderSchema, placeFolderSchema } from '#lib/schemas/notes.ts';
import { folderFlagSchema, folderSkillSchema, newShareSchema } from '#lib/schemas/settings.ts';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { limitedConnections, type LimitedConnection } from '#lib/server/connections.ts';
import { skillsFolder, skillTemplate } from '#lib/server/skills/skills.ts';
import { sendShareInvitationEmail } from '#lib/server/emails.ts';
import { logger } from '#lib/server/logger.ts';
import { setFolderFlagsById, writeNote } from '#lib/server/notes/service.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import { sendSharePendingEmail } from '#lib/server/sharing/emails.ts';
import { createShare, currentPath, ShareError } from '#lib/server/sharing/sharing.ts';
import {
	isWithin,
	NoteError,
	parentFolder,
	siteScope,
	type Scope
} from '#lib/server/notes/scope.ts';
import { requestStamp } from '#lib/server/notes/stamp.ts';
import {
	absolute,
	childPath,
	creatableChoices,
	creatableFolders,
	isShareRoot,
	placeWarnings,
	sharedFolder,
	sharePlaces,
	siteFailure,
	whyNoPlace
} from '#lib/server/notes/site.ts';
import {
	binOf,
	deleteFolder,
	folderMoveWarnings,
	listFolders,
	listNotes,
	mountOf,
	placeSharedFolder,
	renameFolder,
	type WorkspaceFolder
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
	confirm?: string;
	move: { name: string; parent: string };
}

/** The same for a delete: `confirm` is what it changes for the shares it holds (`heldWarningsKey`). */
export interface DeleteFailure {
	error?: NoteActionError;
	confirm?: string;
	deleting: true;
}

/**
 * The folders other people shared that the person put in `here`, a folder of their own, at any
 * depth: a delete of `here` sends them back to the top.
 */
function heldIn(folders: WorkspaceFolder[], here: WorkspaceFolder | undefined): WorkspaceFolder[] {
	return here && !here.shared
		? folders.filter((f) => isShareRoot(f) && isWithin(f.path, here.path))
		: [];
}

/** Each of those by name, with what its way back to the top changes for the person's assistants. */
function heldShares(
	folders: WorkspaceFolder[],
	held: WorkspaceFolder[],
	limited: LimitedConnection[]
): HeldShare[] {
	return held.map((f) => ({
		name: folderName(f.path),
		warnings: placeWarnings(folders, f, [''], limited)['']
	}));
}

/** The folder an old or other path of a shared folder leads to now. */
async function nowAt(
	scope: Scope,
	folders: WorkspaceFolder[],
	path: string
): Promise<WorkspaceFolder | undefined> {
	const now = await currentPath(scope, path);
	return folders.find((f) => f.path === now);
}

/** Opens the folder where it is after a move, with what the page says about it. */
function openMoved(
	done: { from: string; to: string; updatedLinks: string[] },
	notes: number,
	url: URL
): never {
	const query = new URLSearchParams({
		moved: String(notes),
		links: String(done.updatedLinks.length)
	});
	if (parentFolder(done.from) !== parentFolder(done.to)) query.set('place', '1');
	redirect(303, `${absolute(folderHref(done.to), url)}?${query}`);
}

/**
 * What a move does with the parent it was posted with. Its warnings are for the top or a folder of
 * the person's own (`ask`). The page has none for a folder in a share, and none for one that is
 * gone, so a question about these would come again at each save: the first goes on to the service,
 * which has its reason for a refusal.
 */
async function parentNow(
	scope: Scope,
	folders: WorkspaceFolder[],
	parent: string
): Promise<'ask' | 'go_on' | 'gone'> {
	if (parent === '') return 'ask';
	const now = folders.find((f) => f.path === parent) ?? (await nowAt(scope, folders, parent));
	if (!now) return 'gone';
	return now.shared ? 'go_on' : 'ask';
}

/** Puts a folder shared with the person in the place they chose, '' for the top. */
async function placeShare(
	scope: Scope,
	folders: WorkspaceFolder[],
	folder: WorkspaceFolder,
	posted: FormData,
	url: URL
) {
	const form = await superValidate(posted, zod4(placeFolderSchema));
	const { parent } = form.data;
	const move = { name: folderName(folder.path), parent };
	if (!form.valid) {
		return fail(400, { error: { code: 'not_found' }, move } satisfies MoveFailure);
	}
	const into = await parentNow(scope, folders, parent);
	if (into === 'gone') {
		return fail(404, { error: { code: 'not_found' }, move } satisfies MoveFailure);
	}
	if (into === 'ask') {
		const limited = await limitedConnections(scope.userId);
		const confirm = moveWarningKey(placeWarnings(folders, folder, [parent], limited)[parent]);
		if (confirm !== '' && confirm !== form.data.confirm) {
			return fail(409, { confirm, move } satisfies MoveFailure);
		}
	}
	let placed;
	try {
		placed = await placeSharedFolder(scope, folder.path, parent || null, {
			expectedId: form.data.folderId
		});
	} catch (err) {
		const failure = siteFailure(err, folder.path, 'placing a shared folder');
		return fail(failure.status, { ...failure.data, move } satisfies MoveFailure);
	}
	openMoved({ from: folder.path, to: placed.path, updatedLinks: placed.updatedLinks }, 0, url);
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
		const now = await nowAt(scope, folders, path);
		if (now) redirect(303, folderHref(now.path));
		error(404, 'not_found');
	}
	const notes = here
		? await listNotes(scope, { folder: path, direct: true, sortBy: 'modified', limit: 500 })
		: [];
	const targets = creatableFolders(folders);
	const canCreate = targets.includes(path);
	const skills = skillsRoot ? await skillsFolder(scope) : null;
	/** The folder can be renamed, moved and deleted: never the root of a share or of a team space. */
	const canChange = canCreate && path !== here?.shared?.root;
	// A folder moves inside its own notebook, or inside its mount, and never into itself.
	const mountRoot = here?.shared?.root ?? null;
	const sharedFolders = new Set(folders.filter((f) => f.shared).map((f) => f.path));
	const places = sharePlaces(folders, here);
	const held = heldIn(folders, here);
	const limited =
		places.length > 0 || held.length > 0 ? await limitedConnections(locals.user.id) : [];
	const moveParents = canChange
		? [
				...(mountRoot ? [] : ['']),
				...targets.filter(
					(t) => (mountRoot ? isWithin(t, mountRoot) : !sharedFolders.has(t)) && !isWithin(t, path)
				)
			]
		: places;
	const moveWarnings = canChange
		? await folderMoveWarnings(scope, path, moveParents)
		: here && places.length > 0
			? placeWarnings(folders, here, places, limited)
			: {};
	const heldHere = heldShares(folders, held, limited);
	return {
		/** What the forms of this page change: they post it, and change no other folder at its path. */
		id: here?.id ?? '',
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
		/** A folder shared with the person: only its place in their notebook changes, never its name. */
		canPlace: places.length > 0,
		/** Why a folder shared with the person has no other place to go. */
		noPlace: whyNoPlace(folders, here),
		heldShares: heldHere,
		/** What the delete form posts to confirm what it says about them (`heldWarningsKey`). */
		deleteConfirm: heldWarningsKey(heldHere),
		/** Notes are in the folder, at any depth, without those of the shared folders it holds. */
		hasNotes: folders.some(
			(f) => isWithin(f.path, path) && f.shared?.root === here?.shared?.root && f.notes > 0
		),
		targets: creatableChoices(folders),
		/** Where the folder can move ('' is the top of the notebook), and what each place changes for others. */
		moveParents,
		moveWarnings,
		/** What the move form posts to confirm the warnings of each place (`moveWarningKey`). */
		moveConfirm: Object.fromEntries(
			Object.entries(moveWarnings).map(([parent, w]) => [parent, moveWarningKey(w)])
		),
		/** `?move` opens the rename or move form in the page, for browsers without scripts. */
		moveInPage: url.searchParams.has('move'),
		/** `?delete` does the same for the delete form. */
		deleteInPage: url.searchParams.has('delete'),
		/** In the order of their names, as in the tree: a shared folder goes among the others. */
		subfolders: folders
			.filter((f) => f.path.startsWith(`${path}/`) && !f.path.slice(path.length + 1).includes('/'))
			.map((f) => ({ path: f.path, name: folderName(f.path), shared: sharedFolder(f) }))
			.sort(byName)
			.map(({ path, shared }) => ({ path, shared })),
		notes: notes.map(({ path, updatedAt }) => ({ path, updatedAt }))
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
	 * form posts the warnings it showed, and a mismatch shows them again. A folder shared with
	 * the person only changes its place: its form has no name, and a form with one is not for it.
	 */
	rename: async ({ request, params, locals, url }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const posted = await request.formData();
		const scope = siteScope(locals.user.id);
		const path = folderPath(params.path);
		const folders = await listFolders(scope);
		const here = folders.find((f) => f.path === path) ?? (await nowAt(scope, folders, path));
		const same = here?.id === posted.get('folderId');
		const shared = !!here && isShareRoot(here);
		if (here && same && shared && !posted.has('name')) {
			return placeShare(scope, folders, here, posted, url);
		}
		const form = await superValidate(posted, zod4(moveFolderSchema));
		const move = { name: form.data.name, parent: form.data.parent };
		// No folder is here any more, or another one, or the form is not the one of the folder that is here: a form
		// with no name is the one of a shared folder, and one with a name is the one of an own folder.
		if (!here || !same || shared || !posted.has('name')) {
			return fail(404, { error: { code: 'not_found' }, move } satisfies MoveFailure);
		}
		if (!form.valid) return fail(400, { error: { code: 'name' }, move } satisfies MoveFailure);
		let renamed;
		try {
			const to = childPath(form.data.parent, form.data.name);
			if (parentFolder(path) !== form.data.parent) {
				const into = await parentNow(scope, folders, form.data.parent);
				if (into === 'gone') {
					return fail(404, { error: { code: 'not_found' }, move } satisfies MoveFailure);
				}
				if (into === 'ask') {
					const warnings = await folderMoveWarnings(scope, path, [form.data.parent]);
					const confirm = moveWarningKey(warnings[form.data.parent]);
					if (confirm !== '' && confirm !== form.data.confirm) {
						return fail(409, { confirm, move } satisfies MoveFailure);
					}
				}
			}
			renamed = await renameFolder(scope, path, to, { expectedId: form.data.folderId });
		} catch (err) {
			const failure = siteFailure(err, path, 'moving a folder');
			return fail(failure.status, { ...failure.data, move } satisfies MoveFailure);
		}
		openMoved(renamed, renamed.moved, url);
	},

	/**
	 * Deletes the folder. The shared folders it holds go back to the top, so it asks like `rename`
	 * when that changes what assistants can see or do and the form did not post those warnings.
	 */
	delete: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const scope = siteScope(locals.user.id);
		const path = folderPath(params.path);
		const form = await superValidate(request, zod4(deleteFolderSchema));
		const folders = await listFolders(scope);
		const held = heldIn(
			folders,
			folders.find((f) => f.path === path && f.id === form.data.folderId)
		);
		if (held.length > 0) {
			const limited = await limitedConnections(scope.userId);
			const confirm = heldWarningsKey(heldShares(folders, held, limited));
			if (confirm !== '' && confirm !== form.data.confirm) {
				return fail(409, { confirm, deleting: true } satisfies DeleteFailure);
			}
		}
		let deleted;
		let bin: 'own' | 'share' | 'team';
		try {
			bin = await binOf(scope, path);
			deleted = await deleteFolder(scope, path, { expectedId: form.data.folderId });
		} catch (err) {
			const failure = siteFailure(err, path, 'deleting a folder');
			return fail(failure.status, { ...failure.data, deleting: true } satisfies DeleteFailure);
		}
		const query = new URLSearchParams({
			deletedFolder: deleted.path.split('/').at(-1) ?? deleted.path,
			count: String(deleted.deleted.length),
			bin
		});
		redirect(303, `${appPaths.notes}?${query}`);
	}
};
