import { error, fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { ORIGIN } from '$app/env/private';
import { getLocale } from '#lib/paraglide/runtime.js';
import { db } from '#lib/server/db/index.ts';
import {
	checkoutPlans,
	inviteCodeFor,
	plansEnabled,
	saveBillingProfile,
	simulateCheckout,
	stripeCustomerOf,
	usage
} from '#lib/server/plans/plans.ts';
import { plansConfig } from '#lib/server/plans/config.ts';
import {
	addMonths,
	cancellableSubscription,
	getSubscription,
	graceEnd,
	keepSubscription,
	paymentPageUrl,
	resumeNow,
	retryPayment,
	runByStripe,
	simulateFailedPayment,
	startSubscription
} from '#lib/server/billing/subscription.ts';
import {
	createCheckoutSession,
	STRIPE_PAGES,
	stripeEnabled,
	upsertCustomer
} from '#lib/server/billing/stripe.ts';
import { devToolsEnabled } from '#lib/server/dev-tools.ts';
import { sendFlowEmail } from '#lib/server/emails/engine.ts';
import { checkoutSchema } from '#lib/schemas/settings.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import { sharedSkills } from '#lib/server/skills/skills.ts';
import {
	invitationsFor,
	teamFor,
	teamOffered,
	teamsEnabled,
	type TeamView
} from '#lib/server/teams/teams.ts';
import {
	acceptAction,
	checkoutAction,
	createAction,
	declineAction,
	leaveAction,
	teamOffer,
	trialAction,
	userOf
} from '#lib/server/teams/forms.ts';
import type { Actions, PageServerLoad } from './$types';

const TEAM_PAGE = '/settings/team';

/**
 * The person's team as the plan card shows it: a member sees it there and can leave; an admin
 * manages it on the Team tab. Someone without a team gets the team offer.
 */
async function teamSection(user: NonNullable<App.Locals['user']>, mine: TeamView | null) {
	if (!teamsEnabled()) return null;
	const invitations = await invitationsFor(user.id);
	if (!mine) {
		return { mine: null, invitations, offer: teamOffered() ? await teamOffer(user) : null };
	}
	const skills =
		mine.role === 'admin'
			? []
			: ((await sharedSkills(siteScope(user.id))).find((s) => s.mount.kind === 'team')?.skills ??
				[]);
	return {
		mine: {
			name: mine.name,
			mount: mine.mount,
			role: mine.role,
			state: mine.state,
			endedBy: mine.endedBy,
			trialEndsAt: mine.trialEndsAt,
			skills: skills.map((k) => ({ name: k.name, path: k.path }))
		},
		invitations,
		offer: null
	};
}

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const user = locals.user;
	const mine = await teamFor(user.id);
	const team = await teamSection(user, mine);
	if (!plansEnabled()) return { enabled: false as const, team };
	const [u, code, sub] = await Promise.all([
		usage(user.id),
		inviteCodeFor(user.id),
		getSubscription(user.id)
	]);
	const plan = u.plan!;
	return {
		enabled: true as const,
		team,
		plan: {
			id: plan.id,
			isDefault: plan.id === plansConfig()!.defaultPlan,
			fromTeam: plan.fromTeam ? (mine?.name ?? '') : null
		},
		// The simulated billing of a paid plan, while it is not over.
		billing:
			sub && sub.status !== 'ended'
				? {
						status: sub.status,
						interval: sub.interval,
						periodEnd: sub.periodEnd,
						cancelled: sub.cancelAtPeriodEnd,
						pauseFrom: sub.pauseMonths ? sub.periodEnd : null,
						pauseUntil: sub.pauseMonths ? addMonths(sub.periodEnd, sub.pauseMonths) : null,
						pausedUntil: sub.pausedUntil,
						graceEnd: sub.paymentFailedAt ? graceEnd(sub.paymentFailedAt) : null,
						// The failed payment waits for the bank's confirmation on Stripe's page.
						confirm: sub.paymentActionRequired
					}
				: null,
		// A paid plan, also a paused or a past-due one, can be cancelled; a plan from a team or the default one cannot.
		canCancel: (await cancellableSubscription(locals.user.id)) !== null,
		// The development tool fails simulated renewals only; Stripe's are tested with its test clocks.
		devTools: devToolsEnabled && !runByStripe(sub),
		/** Checkouts go to Stripe's page, or are simulated. */
		payments: stripeEnabled() ? ('stripe' as const) : ('simulated' as const),
		limits: {
			notes: plan.noteLimit,
			assistants: plan.limits.assistants,
			sharedFolders: plan.limits.sharedFolders,
			historyDays: plan.limits.historyDays,
			perInvite: plan.limits.notesPerAcceptedInvite,
			notesMax: plan.limits.notesMax
		},
		used: { notes: u.notes, assistants: u.assistants, sharedFolders: u.sharedFolders },
		acceptedInvites: plan.acceptedInvites,
		inviteUrl: new URL(`/convite/${code}`, ORIGIN).href,
		offers: checkoutPlans().filter((id) => id !== plan.id),
		form: await superValidate(
			{
				plan: checkoutPlans()[0] ?? '',
				interval: 'month' as const,
				name: locals.user.name ?? '',
				country: 'PT',
				vatNumber: ''
			},
			zod4(checkoutSchema),
			{ errors: false }
		)
	};
};

export const actions: Actions = {
	checkout: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(checkoutSchema));
		if (!form.valid || !checkoutPlans().includes(form.data.plan)) return fail(400, { form });
		if (stripeEnabled()) {
			// One running subscription at a time: a plan that is still billed has nothing to buy.
			const sub = await getSubscription(locals.user.id);
			if (sub && sub.status !== 'ended') redirect(303, '/settings/plan');
			const locale = getLocale() === 'en' ? 'en' : 'pt-pt';
			const customerId = await upsertCustomer(await stripeCustomerOf(locals.user.id), {
				name: form.data.name,
				email: locals.user.email,
				country: form.data.country,
				vatNumber: form.data.vatNumber || undefined,
				locale
			});
			await saveBillingProfile(db, locals.user.id, {
				name: form.data.name,
				country: form.data.country,
				vatNumber: form.data.vatNumber || undefined,
				stripeCustomerId: customerId
			});
			redirect(
				303,
				await createCheckoutSession({
					customerId,
					plan: form.data.plan,
					interval: form.data.interval,
					quantity: 1,
					locale,
					metadata: {
						caderno_kind: 'personal',
						caderno_account: locals.user.id,
						caderno_plan: form.data.plan
					},
					cancelPath: '/settings/plan'
				}),
				STRIPE_PAGES
			);
		}
		await simulateCheckout(locals.user.id, {
			plan: form.data.plan,
			name: form.data.name,
			country: form.data.country,
			vatNumber: form.data.vatNumber || undefined
		});
		await startSubscription(locals.user.id, form.data.plan, form.data.interval);
		await sendFlowEmail(locals.user.id, 'C5', { key: `C5:${Date.now()}` });
		return message(form, { kind: 'upgraded', plan: form.data.plan });
	},
	keep: async ({ locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		await keepSubscription(locals.user.id);
		return { billingChanged: true };
	},
	resume: async ({ locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		await resumeNow(locals.user.id);
		return { billingChanged: true };
	},
	retry: async ({ locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		// With Stripe, the person pays the open invoice, or confirms it, on Stripe's page.
		const url = await paymentPageUrl(locals.user.id);
		if (url) redirect(303, url, STRIPE_PAGES);
		await retryPayment(locals.user.id);
		return { billingChanged: true };
	},
	// Development only: the renewal charge fails now, so flow D can be tested end to end.
	failPayment: async ({ locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		if (!devToolsEnabled) error(404, 'not_found');
		await simulateFailedPayment(locals.user.id);
		return { billingChanged: true };
	},

	// The team offer: a new team's admin goes on to the Team tab.
	teamTrial: (event) => trialAction(event, TEAM_PAGE),
	teamCreate: (event) => createAction(event, TEAM_PAGE),
	teamCheckout: async (event) => {
		// The seats of an existing team change on the Team tab.
		if (await teamFor(userOf(event.locals).id)) redirect(303, TEAM_PAGE);
		return checkoutAction(event, TEAM_PAGE);
	},
	teamAccept: (event) => acceptAction(event),
	teamDecline: (event) => declineAction(event),
	teamLeave: (event) => leaveAction(event)
};
