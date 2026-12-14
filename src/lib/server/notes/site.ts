/**
 * What the site's note and folder forms share: the path built from a name and a folder,
 * which folders accept new notes, and refusals turned into codes the page can explain.
 * The rules themselves live in the notes service; nothing here decides what is allowed.
 */
import { fail, type ActionFailure } from '@sveltejs/kit';
import type { NoteActionError } from '#lib/notes/actions.ts';
import type { FolderMoveWarnings, NoPlace } from '#lib/notes/folder-move.ts';
import { folderName } from '#lib/notes/mount-path.ts';
import type { FolderRef, SharedFolder } from '#lib/notes/shared-folder.ts';
import { isSkillsFolder } from '#lib/notes/skills.ts';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import type { LimitedConnection } from '#lib/server/connections.ts';
import { logger } from '#lib/server/logger.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import { isInSkillsFolder } from '#lib/server/skills/constants.ts';
import { isWithin, NoteError, parentFolder } from './scope';
import type { WorkspaceFolder } from './workspace';

/**
 * A link from `resolve()` made absolute against the action's URL. `resolve()` may give a
 * path relative to the request, and a form posted from another page would follow it from
 * there.
 */
export function absolute(href: string, base: URL): string {
	const url = new URL(href, base);
	return `${url.pathname}${url.search}`;
}

/** `folder/name`, or `name` at the top. A name is one segment: no slashes. */
export function childPath(folder: string, name: string): string {
	const clean = name.trim();
	if (/[/\\]/.test(clean)) throw new NoteError('invalid_path', () => `Invalid name: "${name}"`);
	return folder ? `${folder}/${clean}` : clean;
}

/**
 * Folders where the person can add notes from the site. Own folders always; in a mount,
 * only with write access, outside protected folders and outside skills folders the person
 * may not change. The service checks again on every write.
 */
export function creatableFolders(folders: WorkspaceFolder[]): string[] {
	return folders
		.filter(
			(f) =>
				!f.shared ||
				(f.shared.access === 'write' &&
					!f.isProtected &&
					!(f.shared.skillsLocked && isInSkillsFolder(`${f.path}/_.md`)))
		)
		.map((f) => f.path);
}

/** Whose a folder is, as the site's lists say it; null for one of the person's own. */
export function sharedFolder(folder: WorkspaceFolder | undefined): SharedFolder | null {
	if (!folder?.shared) return null;
	const { kind, ownerName, root } = folder.shared;
	return { kind, ownerName, root };
}

/** The folders for new notes (`creatableFolders`) as the choices of a form. */
export function creatableChoices(folders: WorkspaceFolder[]): FolderRef[] {
	const creatable = new Set(creatableFolders(folders));
	return folders
		.filter((f) => creatable.has(f.path))
		.map((f) => ({ id: f.id, path: f.path, shared: sharedFolder(f) }));
}

/** A folder other people shared with the person, itself: not one inside it, nor the team space. */
export function isShareRoot(folder: WorkspaceFolder): boolean {
	return folder.shared?.kind === 'share' && folder.shared.root === folder.path;
}

/**
 * Where the person can put a folder shared with them: '' is the default place, then their own
 * folders. Empty for any other folder, the team space included, and when there is nowhere else
 * to go. The service checks the place again (`placeShare`).
 */
export function sharePlaces(
	folders: WorkspaceFolder[],
	folder: WorkspaceFolder | undefined
): string[] {
	if (!folder || !isShareRoot(folder)) return [];
	// A share named "Skills" would be where the rules of the folder around it go.
	const own = isSkillsFolder(folderName(folder.path))
		? []
		: folders.filter((f) => !f.shared && !isInSkillsFolder(`${f.path}/_.md`)).map((f) => f.path);
	const places = ['', ...own];
	return places.some((place) => place !== parentFolder(folder.path)) ? places : [];
}

/**
 * Why `sharePlaces` has nothing for a folder shared with the person; null when it has, and for any
 * other folder.
 */
export function whyNoPlace(
	folders: WorkspaceFolder[],
	folder: WorkspaceFolder | undefined
): NoPlace | null {
	if (!folder || !isShareRoot(folder) || sharePlaces(folders, folder).length > 0) return null;
	return isSkillsFolder(folderName(folder.path)) ? 'named_skills' : 'no_folder';
}

/**
 * What each place ('' is the top) changes in what the person's assistants see of the shared folder
 * and may do in it. One the person only reads, or that its owner protects, is never theirs to
 * change, so a protected place says nothing then. `limited` are the connections that see only some
 * folders: each sees the share inside a folder it was given, and everywhere when it was given the
 * share. A private folder, now or then, is the same for all of them, so it names none.
 */
export function placeWarnings(
	folders: WorkspaceFolder[],
	folder: WorkspaceFolder,
	places: string[],
	limited: LimitedConnection[]
): Record<string, FolderMoveWarnings> {
	const marks = new Map(folders.filter((f) => !f.shared).map((f) => [f.path, f]));
	const open = { isPrivate: false, isProtected: false };
	const at = parentFolder(folder.path);
	const now = marks.get(at) ?? open;
	const changes = !folder.isProtected;
	const byPlace = limited.filter((c) => !c.sharedFolderIds.includes(folder.id));
	const sees = (c: LimitedConnection, place: string) =>
		place !== '' && c.folderPaths.some((given) => isWithin(place, given));
	const names = (connections: LimitedConnection[]) => connections.map((c) => c.name);
	return Object.fromEntries(
		places.map((place) => {
			const then = marks.get(place) ?? open;
			const named = now.isPrivate || then.isPrivate ? [] : byPlace;
			return [
				place,
				{
					leavesPrivate: now.isPrivate && !then.isPrivate,
					intoShare: null,
					entersPrivate: !now.isPrivate && then.isPrivate,
					entersProtected: changes && !then.isPrivate && then.isProtected && !now.isProtected,
					leavesProtected: changes && !then.isPrivate && now.isProtected && !then.isProtected,
					seenBy: names(named.filter((c) => sees(c, place) && !sees(c, at))),
					lostBy: names(named.filter((c) => sees(c, at) && !sees(c, place)))
				}
			];
		})
	);
}

export function actionError(err: unknown, shared: boolean): NoteActionError | null {
	if (err instanceof LimitError) return { code: shared ? 'limit_shared' : 'limit', max: err.max };
	if (!(err instanceof NoteError)) return null;
	switch (err.code) {
		case 'invalid_path':
			return {
				code:
					err.reason === 'too_long' || err.reason === 'dot_name' || err.reason === 'invisible'
						? err.reason
						: 'name'
			};
		case 'exists':
		case 'conflict':
			return { code: 'exists' };
		case 'not_found':
			return { code: 'not_found' };
		case 'invalid_request':
			return { code: err.reason === 'across' ? 'across' : 'same' };
		case 'too_large':
			return { code: 'too_large' };
		case 'busy':
			return { code: 'busy' };
		case 'storage_full':
			return { code: shared ? 'storage_full_shared' : 'storage_full' };
		default:
			return { code: err.reason && err.reason !== 'suspended' ? err.reason : 'access' };
	}
}

/**
 * A refused change as a form failure the page shows; anything unexpected is logged. It throws the
 * redirect to the notice for a person whose account is suspended (`noticeWhenSuspended`).
 */
export function siteFailure(
	err: unknown,
	path: string,
	what: string
): ActionFailure<{ error: NoteActionError }> {
	noticeWhenSuspended(err);
	const error = actionError(err, err instanceof NoteError && err.inMount);
	if (error) {
		const status =
			error.code === 'not_found'
				? 404
				: error.code === 'busy'
					? 503
					: error.code.startsWith('limit') || error.code.startsWith('storage')
						? 403
						: 400;
		return fail(status, { error });
	}
	logger.error({ err, path }, `${what} from the site failed`);
	return fail(500, { error: { code: 'error' } });
}

/** An invalid form: the name is missing or too long. */
export function invalidName(): ActionFailure<{ error: NoteActionError }> {
	return fail(400, { error: { code: 'name' } });
}
