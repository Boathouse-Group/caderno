import type { SubmitFunction } from '$app/forms';

/**
 * What a page's confirmation alert dialog shows: a short question as the title, a sentence or
 * two on what happens, and the answer that agrees.
 */
export interface Question {
	title: string;
	description: string;
	/** The label of the button that agrees, usually the label of the button that asked. */
	action: string;
	/** The agreeing button is drawn as a destructive action. */
	danger?: boolean;
}

/**
 * `use:enhance` for a form that asks before it posts: the post goes only after a yes in the
 * page's alert dialog (`ask` comes from `createConfirm<Question>()`). Without JavaScript the
 * form posts straight away, as it did with the browser's `confirm()`.
 */
export function askFirst(
	ask: (question: Question) => Promise<boolean>,
	question: Question
): SubmitFunction {
	return async ({ cancel }) => {
		if (!(await ask(question))) cancel();
	};
}
