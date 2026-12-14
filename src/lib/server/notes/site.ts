/**
 * What the site's note and folder forms share: the path built from a name and a folder,
 * which folders accept new notes, and refusals turned into codes the page can explain.
 * The rules themselves live in the notes service; nothing here decides what is allowed.
 */
import { fail, type ActionFailure } from '@sveltejs/kit';
import type { NoteActionError } from '#lib/notes/actions.ts';
import type { FolderRef, SharedFolder } from '#lib/notes/shared-folder.ts';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { logger } from '#lib/server/logger.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import { isInSkillsFolder } from '#lib/server/skills/constants.ts';
import { NoteError } from './scope';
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
		.map((f) => ({ path: f.path, shared: sharedFolder(f) }));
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
