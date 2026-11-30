import type { ActionResult, SubmitFunction } from '$app/forms';

/** Whether an action's redirect leads to another site (Stripe's pages). */
function external(location: string): URL | null {
	const target = new URL(location, window.location.href);
	return target.origin === window.location.origin ? null : target;
}

/**
 * A checkout form's `onResult`: an action that answers with a redirect to another site
 * (Stripe Checkout, or Stripe's page for an open invoice) is followed as a full page load,
 * since the app's client navigation only opens its own pages.
 */
export function leaveForStripe({ result, cancel }: { result: ActionResult; cancel: () => void }) {
	if (result.type !== 'redirect') return;
	const target = external(result.location);
	if (!target) return;
	cancel();
	window.location.assign(target.href);
}

/** The same for a form enhanced with SvelteKit's `enhance`, such as "Try the payment again". */
export const followToStripe: SubmitFunction = () => {
	return async ({ result, update }) => {
		const target = result.type === 'redirect' ? external(result.location) : null;
		if (target) window.location.assign(target.href);
		else await update();
	};
};
