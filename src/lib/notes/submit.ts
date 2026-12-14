import { applyAction, type SubmitFunction } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import type { NoteActionError } from './actions';

/** The state of a dialog form: waiting for the server, or showing a refusal. */
export interface DialogFormState {
	pending: boolean;
	error: NoteActionError | null;
}

/** What a post gets back when the warnings it confirms are not the ones of now. */
interface Unconfirmed {
	error?: NoteActionError;
	/** The warnings of now, as the form posts them. Only an answer without `error` asks again. */
	confirm?: string;
}

/**
 * `use:enhance` for the note and folder dialogs. A refusal stays in the dialog; success
 * (a redirect) calls `done`, which closes it, and follows the redirect. An answer that asks to
 * confirm other warnings loads the page's data again, so the dialog shows them and the next post
 * confirms them. Works for actions of another page too.
 */
export function dialogSubmit(state: DialogFormState, done: () => void): SubmitFunction {
	return () => {
		state.pending = true;
		state.error = null;
		return async ({ result }) => {
			state.pending = false;
			if (result.type === 'failure') {
				const { error, confirm } = (result.data ?? {}) as Unconfirmed;
				if (!error && confirm !== undefined) await invalidateAll();
				else state.error = error ?? { code: 'error' };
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
