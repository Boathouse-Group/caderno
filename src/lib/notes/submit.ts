import { applyAction, type SubmitFunction } from '$app/forms';
import type { NoteActionError } from './actions';

/** The state of a dialog form: waiting for the server, or showing a refusal. */
export interface DialogFormState {
	pending: boolean;
	error: NoteActionError | null;
}

/**
 * `use:enhance` for the note and folder dialogs. A refusal stays in the dialog; success
 * (a redirect) calls `done`, which closes it, and follows the redirect. Works for actions
 * of another page too.
 */
export function dialogSubmit(state: DialogFormState, done: () => void): SubmitFunction {
	return () => {
		state.pending = true;
		state.error = null;
		return async ({ result }) => {
			state.pending = false;
			if (result.type === 'failure') {
				state.error = (result.data?.error as NoteActionError | undefined) ?? { code: 'error' };
				return;
			}
			if (result.type === 'error') {
				state.error = { code: 'error' };
				return;
			}
			done();
			await applyAction(result);
		};
	};
}
