import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import type { Proration } from '#lib/billing/proration.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { STRIPE_PAGES, stripeEnabled } from '#lib/server/billing/stripe.ts';
import {
	teamCheckoutSchema,
	teamInvitationSchema,
	teamNameSchema,
	teamTrialSchema
} from '#lib/schemas/settings.ts';
import {
	acceptInvitation,
	checkoutTeam,
	createTeam,
	declineInvitation,
	leaveTeam,
	mayCreateTeam,
	seatRange,
	stripeTeamCheckout,
	teamCheckout,
	teamFor,
	teamPlans,
	teamSeatAmount,
	teamTrialTerms,
	trialAvailable,
	TeamError,
	type TeamView
} from './teams.ts';

/**
 * The team forms shared by the plan page (the offer to someone without a team, joining and
 * leaving) and the team page (its admins' checkout).
 */

export type CheckoutMessage =
	| { kind: 'paid' }
	| { kind: 'unavailable' }
	| { kind: 'seats'; seats: number; proration: Proration; currency: string | null };

type User = NonNullable<App.Locals['user']>;

export function userOf(locals: App.Locals): User {
	if (!locals.user) error(401, 'not_signed_in');
	return locals.user;
}

/** A refusal the page explains in one line. */
export function refused(err: unknown) {
	if (err instanceof TeamError) {
		const status = err.code === 'forbidden' ? 403 : err.code === 'not_found' ? 404 : 409;
		return fail(status, { teamError: err.code });
	}
	throw err;
}

/** The team checkout form: a new team's, or the seats of the person's team. */
export function teamCheckoutForm(user: User, mine: TeamView | null) {
	return superValidate(
		{
			teamName: '',
			seats: Math.max(seatRange().min, mine?.seatsUsed ?? 0),
			interval: mine?.billing?.interval ?? ('month' as const),
			name: user.name ?? '',
			country: 'PT',
			vatNumber: ''
		},
		zod4(teamCheckoutSchema),
		{ id: 'team-checkout', errors: false }
	);
}

/** What someone without a team is offered: the trial and the purchase, or, without plans, a new team. */
export async function teamOffer(user: User) {
	return {
		/** The team plan is configured: a trial, a checkout and seats. Without it a team has none of them. */
		plans: teamPlans(),
		/** The team plan can be bought here; without it the page shows no offer (`teamOffered`). */
		checkout: teamCheckout(),
		/** Checkouts go to Stripe's page, or are simulated. */
		payments: stripeEnabled() ? ('stripe' as const) : ('simulated' as const),
		seatRange: seatRange(),
		/** The trial's terms, or null where there is no trial to start. */
		trial: teamTrialTerms(),
		trialAvailable: await trialAvailable(user.id),
		/** Where there are no plans: whether this person may create a team. */
		mayCreate: await mayCreateTeam(user.id),
		trialForm: await superValidate({ teamName: '' }, zod4(teamTrialSchema), {
			id: 'team-trial',
			errors: false
		}),
		createForm: await superValidate({ teamName: '' }, zod4(teamTrialSchema), {
			id: 'team-create',
			errors: false
		}),
		checkoutForm: await teamCheckoutForm(user, null)
	};
}

/** Starts the trial; `then` is where a new team's admin goes next. */
export async function trialAction({ request, locals }: RequestEvent, then?: string) {
	const me = userOf(locals);
	const form = await superValidate(request, zod4(teamTrialSchema), { id: 'team-trial' });
	if (!form.valid) return fail(400, { form });
	try {
		await createTeam({ creatorId: me.id, name: form.data.teamName, trial: true });
	} catch (err) {
		if (err instanceof TeamError) return setError(form, 'teamName', err.code);
		throw err;
	}
	if (then) redirect(303, then);
	return { form };
}

/** Creates a team where there are no plans. */
export async function createAction({ request, locals }: RequestEvent, then?: string) {
	const me = userOf(locals);
	const form = await superValidate(request, zod4(teamTrialSchema), { id: 'team-create' });
	if (!form.valid) return fail(400, { form });
	try {
		await createTeam({
			creatorId: me.id,
			name: form.data.teamName,
			trial: false,
			selfHosted: true
		});
	} catch (err) {
		if (err instanceof TeamError) return setError(form, 'teamName', err.code);
		throw err;
	}
	if (then) redirect(303, then);
	return { form };
}

/** The simulated team checkout: a new team, or the seats of the person's team. */
export async function checkoutAction({ request, locals }: RequestEvent, then?: string) {
	const me = userOf(locals);
	const form = await superValidate(request, zod4(teamCheckoutSchema), { id: 'team-checkout' });
	if (!form.valid) return fail(400, { form });
	// Below the configured minimum, as the field's own range would say without scripts.
	if (form.data.seats < seatRange().min) return setError(form, 'seats', 'range');
	const billing = {
		name: form.data.name,
		country: form.data.country,
		vatNumber: form.data.vatNumber || undefined,
		interval: form.data.interval
	};
	if (stripeEnabled()) {
		let result: Awaited<ReturnType<typeof stripeTeamCheckout>>;
		try {
			const locale = getLocale() === 'en' ? ('en' as const) : ('pt-pt' as const);
			const payer = { id: me.id, email: me.email, locale };
			result = await stripeTeamCheckout(payer, {
				teamName: form.data.teamName,
				seats: form.data.seats,
				billing
			});
		} catch (err) {
			if (err instanceof TeamError) {
				// A new paid period that Stripe offers no page for (a failed payment with no open
				// invoice): a message for the form, not for a field that an existing team's form lacks.
				if (err.code === 'disabled') {
					return message<CheckoutMessage>(form, { kind: 'unavailable' }, { status: 409 });
				}
				return setError(form, err.code === 'seats' ? 'seats' : 'teamName', err.code);
			}
			throw err;
		}
		// Stripe Checkout, or Stripe's page for the open invoice of a failed payment.
		if ('url' in result) redirect(303, result.url, STRIPE_PAGES);
		if (result.proration) {
			const interval = (await teamFor(me.id))?.billing?.interval ?? 'month';
			return message<CheckoutMessage>(form, {
				kind: 'seats',
				seats: form.data.seats,
				proration: result.proration,
				currency: teamSeatAmount(interval)?.currency ?? null
			});
		}
		return message<CheckoutMessage>(form, { kind: 'paid' });
	}
	try {
		if (await teamFor(me.id)) {
			const { proration } = await checkoutTeam(me.id, { seats: form.data.seats, billing });
			if (proration) {
				const interval = (await teamFor(me.id))?.billing?.interval ?? 'month';
				return message<CheckoutMessage>(form, {
					kind: 'seats',
					seats: form.data.seats,
					proration,
					currency: teamSeatAmount(interval)?.currency ?? null
				});
			}
		} else {
			const name = teamNameSchema.safeParse(form.data.teamName);
			if (!name.success) return setError(form, 'teamName', 'invalid');
			await createTeam({
				creatorId: me.id,
				name: name.data,
				trial: false,
				seats: form.data.seats,
				billing
			});
		}
	} catch (err) {
		if (err instanceof TeamError) {
			return setError(form, err.code === 'seats' ? 'seats' : 'teamName', err.code);
		}
		throw err;
	}
	if (then) redirect(303, then);
	return message<CheckoutMessage>(form, { kind: 'paid' });
}

export async function acceptAction({ request, locals }: RequestEvent) {
	const me = userOf(locals);
	const form = await superValidate(request, zod4(teamInvitationSchema));
	if (!form.valid) return fail(400, { form });
	try {
		await acceptInvitation(me.id, form.data.id);
	} catch (err) {
		return refused(err);
	}
	return { done: 'joined' };
}

export async function declineAction({ request, locals }: RequestEvent) {
	const me = userOf(locals);
	const form = await superValidate(request, zod4(teamInvitationSchema));
	if (!form.valid) return fail(400, { form });
	try {
		await declineInvitation(me.id, form.data.id);
	} catch (err) {
		return refused(err);
	}
	return { done: 'declined' };
}

export async function leaveAction({ locals }: RequestEvent) {
	const me = userOf(locals);
	try {
		await leaveTeam(me.id);
	} catch (err) {
		return refused(err);
	}
	return { done: 'left' };
}
