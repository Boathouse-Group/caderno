import { m } from '#lib/paraglide/messages.js';
import { MAX_NOTE_KB } from './limits.ts';

/** Why the site refused to create, rename, move or delete a note or a folder. */
export type NoteActionCode =
	| 'name'
	| 'exists'
	| 'not_found'
	| 'same'
	| 'access'
	| 'protected'
	| 'skills_team'
	| 'skills_share'
	| 'marked'
	| 'shared'
	| 'hidden'
	| 'mount_root'
	| 'across'
	| 'among_skills'
	| 'private_share'
	| 'share_overlap'
	| 'too_long'
	| 'dot_name'
	| 'invisible'
	| 'limit'
	| 'limit_shared'
	| 'storage_full'
	| 'storage_full_shared'
	| 'too_large'
	| 'busy'
	| 'error';

export interface NoteActionError {
	code: NoteActionCode;
	/** The note limit, for `limit` and `limit_shared`. */
	max?: number;
}

/**
 * The refusal in plain words, for a note, for a folder, or for a shared folder, where only the
 * place can be the cause.
 */
export function noteActionMessage(
	error: NoteActionError,
	kind: 'note' | 'folder' | 'share'
): string {
	if (kind === 'share') {
		if (error.code === 'exists') return m.shared_move_exists();
		if (error.code === 'same') return m.shared_move_same();
		if (error.code === 'across') return m.shared_move_across();
	}
	switch (error.code) {
		case 'name':
			return m.notes_action_name();
		case 'exists':
			return kind === 'note' ? m.notes_action_exists_note() : m.notes_action_exists_folder();
		case 'not_found':
			return m.notes_action_not_found();
		case 'same':
			return m.notes_action_same();
		case 'access':
			return m.notes_action_access();
		case 'protected':
			return m.notes_action_protected();
		case 'skills_team':
			return m.notes_action_skills_team();
		case 'skills_share':
			return m.notes_action_skills_share();
		case 'marked':
			return m.notes_action_marked();
		case 'shared':
			return m.notes_action_shared();
		case 'hidden':
			return m.notes_action_hidden();
		case 'mount_root':
			return m.notes_action_mount_root();
		case 'across':
			return m.notes_action_across();
		case 'among_skills':
			return m.notes_action_among_skills();
		case 'private_share':
			return m.notes_action_private_share();
		case 'share_overlap':
			return m.notes_action_share_overlap();
		case 'too_long':
			// A long note name keeps the name's message; for a folder the place is the cause.
			return kind === 'note' ? m.notes_action_name() : m.notes_action_too_long();
		case 'dot_name':
			return m.notes_action_name_dot();
		case 'invisible':
			return m.notes_action_name_invisible();
		case 'limit':
			return m.limit_notes({ max: error.max ?? 0 });
		case 'limit_shared':
			return m.notes_action_limit_shared({ max: error.max ?? 0 });
		case 'storage_full':
			return m.storage_full();
		case 'storage_full_shared':
			return m.storage_full_shared();
		case 'too_large':
			return m.notes_too_large({ kb: MAX_NOTE_KB });
		case 'busy':
			return m.notes_action_busy();
		default:
			return m.notes_action_error();
	}
}
