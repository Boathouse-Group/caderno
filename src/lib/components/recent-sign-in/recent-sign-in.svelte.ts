import type { SubmitFunction } from '$app/forms';
import type { Question } from '#lib/confirm.ts';

/**
 * The recent sign-in in the browser (the Admin tab, and connection edits that add access):
 * whether the sign-in is recent, and the window that makes it recent again. An action that
 * needs it waits for the window, then goes on.
 */
export class RecentSignIn {
	open = $state(false);
	#freshUntil: number;
	readonly #minutes: number;
	#waiting: ((ok: boolean) => void) | null = null;

	constructor(freshUntil: number, minutes: number) {
		this.#freshUntil = freshUntil;
		this.#minutes = minutes;
	}

	fresh(now = Date.now()): boolean {
		return now < this.#freshUntil;
	}

	/** Opens the window; true once the admin signed in again, false when they closed it. */
	confirm(): Promise<boolean> {
		this.#waiting?.(false);
		this.open = true;
		return new Promise((resolve) => (this.#waiting = resolve));
	}

	/** True at once while the sign-in is recent; otherwise the window decides. */
	ensure(): Promise<boolean> {
		return this.fresh() ? Promise.resolve(true) : this.confirm();
	}

	/** The server found the sign-in old (the page was open past the minutes): ask again. */
	expire(): void {
		this.#freshUntil = 0;
	}

	/** The window's answer: a new sign-in, or closed without one. */
	finish(ok: boolean): void {
		if (ok) this.#freshUntil = Date.now() + this.#minutes * 60_000;
		this.open = false;
		const waiting = this.#waiting;
		this.#waiting = null;
		waiting?.(ok);
	}
}

/** Forms posted again after the window: they skip the questions they already answered. */
const posting = new WeakSet<HTMLFormElement>();

/**
 * `use:enhance` for an action of the tab: a recent sign-in first (the window, when the sign-in
 * is not recent), then the action's own question if it has one, then the post. When the
 * server still finds the sign-in old, the window opens and the same form posts again, with
 * what was typed in it.
 */
export function guarded(
	recent: RecentSignIn,
	ask?: (question: Question) => Promise<boolean>,
	question?: Question,
	/** Whether this post needs the recent sign-in; every post does without it. */
	needed: () => boolean = () => true
): SubmitFunction {
	return async ({ cancel, formElement, submitter }) => {
		if (posting.has(formElement)) {
			posting.delete(formElement);
		} else {
			if (needed() && !(await recent.ensure())) return cancel();
			if (question && ask && !(await ask(question))) return cancel();
		}
		return async ({ result, update }) => {
			if (result.type === 'failure' && result.data?.reauth) {
				if (await recent.confirm()) {
					posting.add(formElement);
					formElement.requestSubmit(submitter instanceof HTMLElement ? submitter : null);
				}
				return;
			}
			await update();
		};
	};
}
