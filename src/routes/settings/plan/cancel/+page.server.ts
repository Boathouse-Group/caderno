import { error, redirect } from '@sveltejs/kit';
import { cancelPlanSchema } from '#lib/schemas/settings.ts';
import {
	canPause,
	cancellableSubscription,
	cancelSubscription,
	pauseSubscription,
	switchToAnnual
} from '#lib/server/billing/subscription.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * The paid personal subscription of the person, or back to the plan page: the default plan,
 * a plan that comes from a team and one that already ended have nothing to cancel. An active,
 * past due or paused subscription can be cancelled.
 */
async function ownSubscription(userId: string) {
	const found = await cancellableSubscription(userId);
	if (!found) redirect(303, '/settings/plan');
	return found.sub;
}

/** One question, the pause and the yearly billing offered instead, and the export by hand. */
export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const sub = await ownSubscription(locals.user.id);
	const running = sub?.status === 'active' && !sub.cancelAtPeriodEnd;
	return {
		// A pause is offered for simulated billing only (decision 0129).
		periodEnd: sub && canPause(sub) ? sub.periodEnd : null,
		canSwitchToAnnual: running && sub.interval === 'month'
	};
};

async function choices(request: Request) {
	return cancelPlanSchema.parse(Object.fromEntries(await request.formData()));
}

export const actions: Actions = {
	cancel: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		await ownSubscription(locals.user.id);
		const { reason } = await choices(request);
		await cancelSubscription(locals.user.id, reason ?? null);
		redirect(303, '/settings/plan');
	},
	pause: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		await ownSubscription(locals.user.id);
		const { reason, months } = await choices(request);
		await pauseSubscription(locals.user.id, months, reason ?? null);
		redirect(303, '/settings/plan');
	},
	annual: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		await ownSubscription(locals.user.id);
		const { reason } = await choices(request);
		// False: nothing was left to switch or charge (another tab did it); the plan page shows
		// the plan as it is either way.
		await switchToAnnual(locals.user.id, reason ?? null);
		redirect(303, '/settings/plan');
	}
};
