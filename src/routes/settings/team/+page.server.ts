import { error, fail, isActionFailure, redirect } from '@sveltejs/kit';
import { message, setError, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { ORIGIN } from '$app/env/private';
import { noteHref } from '#lib/notes/href.ts';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { addMonths } from '#lib/server/billing/subscription.ts';
import { devToolsEnabled } from '#lib/server/dev-tools.ts';
import { sendTeamInvitationEmail } from '#lib/server/emails.ts';
import { logger } from '#lib/server/logger.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import { writeNote } from '#lib/server/notes/workspace.ts';
import { LimitError } from '#lib/server/plans/plans.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import { sharedSkills, SKILLS_FOLDER, skillTemplate } from '#lib/server/skills/skills.ts';
import { LEFT_BY_DELETION } from '../../../../scripts/account-deletion.ts';
import {
	cancelInvitation,
	inviteMember,
	invitationsFor,
	listMembers,
	listTeamInvitations,
	listTeamTrash,
	recentTeamEvents,
	removeMember,
	renameTeam,
	restoreTeamTrash,
	retryTeamPayment,
	revokeMemberConnections,
	seatRange,
	setRole,
	simulateTeamFailedPayment,
	teamCheckout,
	teamFor,
	teamPaymentPageUrl,
	teamPlans,
	teamSeatAmount,
	teamsEnabled,
	TeamError
} from '#lib/server/teams/teams.ts';
import { STRIPE_PAGES, stripeEnabled } from '#lib/server/billing/stripe.ts';
import {
	checkoutAction,
	leaveAction,
	refused,
	teamCheckoutForm,
	userOf
} from '#lib/server/teams/forms.ts';
import { appPaths } from '#lib/paths.ts';
import {
	newSkillSchema,
	teamInvitationSchema,
	teamInviteSchema,
	teamMemberSchema,
	teamRoleSchema,
	teamTrialSchema,
	trashItemSchema
} from '#lib/schemas/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export type InviteMessage =
	{ kind: 'invited'; email: string; hasAccount: boolean } | { kind: 'limited' };
export type { CheckoutMessage } from '#lib/server/teams/forms.ts';
export type RenameMessage = { kind: 'renamed' };

/**
 * The page of a team's admins. Everyone else finds their team, its offer and their invitations
 * on the plan page.
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) redirect(303, appPaths.login);
	if (!teamsEnabled()) redirect(303, '/settings/plan');
	const userId = locals.user.id;
	const mine = await teamFor(userId);
	// The return from Checkout says what became of the payment; the plan page shows it when the
	// team is not there yet (a new team starts when Stripe says so).
	const payment = url.searchParams.get('payment');
	const planPage =
		payment === 'pending' || payment === 'refused'
			? `/settings/plan?payment=${payment}`
			: '/settings/plan';
	if (!mine) {
		// The pricing page's "Try it free" lands here: the plan page opens the team offer.
		const invited = (await invitationsFor(userId)).length > 0;
		redirect(303, invited || planPage !== '/settings/plan' ? planPage : '/settings/plan?team');
	}
	if (mine.role !== 'admin') redirect(303, planPage);

	// A paid team whose payment is up to date changes its seats within the current period.
	const b = mine.billing;
	const seatChange =
		mine.state === 'active' && b?.status === 'active' && mine.seats !== null
			? {
					seats: mine.seats,
					periodStart: addMonths(b.periodEnd, b.interval === 'year' ? -12 : -1),
					periodEnd: b.periodEnd,
					now: new Date(),
					seatAmount: teamSeatAmount(b.interval)
				}
			: null;
	const [members, skills] = await Promise.all([
		listMembers(userId),
		sharedSkills(siteScope(userId))
	]);
	const teamSkills = skills.find((s) => s.mount.kind === 'team')?.skills ?? [];
	return {
		/** The team plan is configured: a trial, a checkout and seats. Without it a team has none of them. */
		plans: teamPlans(),
		/** The team plan can be bought here: the purchase after the trial and seat changes. */
		checkout: teamCheckout(),
		seatRange: seatRange(),
		checkoutForm: await teamCheckoutForm(locals.user, mine),
		// The development tool fails simulated renewals only; Stripe's are tested with its test clocks.
		devTools: devToolsEnabled && !stripeEnabled(),
		/** Checkouts go to Stripe's page, or are simulated. */
		payments: stripeEnabled() ? ('stripe' as const) : ('simulated' as const),
		team: mine,
		seatChange,
		members: members.map((mm) => ({ ...mm, you: mm.userId === userId })),
		// The list links each skill to its note, which renders there: the page sends no text.
		skills: teamSkills.map((k) => ({ name: k.name, description: k.description, path: k.path })),
		admin: {
			invitations: await listTeamInvitations(userId),
			trash: await listTeamTrash(userId),
			events: (await recentTeamEvents(userId)).map((e) => ({
				id: e.id,
				at: e.at,
				kind: e.kind,
				accountDeleted: e.details.reason === LEFT_BY_DELETION.reason,
				actor: e.actorLabel,
				system: e.actorId === null && e.actorLabel === null,
				via: e.via,
				subject: e.subject,
				/** The old path of a folder that got a new name or place. */
				previousPath:
					e.kind.startsWith('folder_') && typeof e.details.from === 'string' ? e.details.from : null
			})),
			renameForm: await superValidate({ teamName: mine.name }, zod4(teamTrialSchema), {
				id: 'team-rename',
				errors: false
			}),
			inviteForm: await superValidate({ email: '' }, zod4(teamInviteSchema), {
				id: 'team-invite',
				errors: false
			}),
			skillForm: await superValidate(
				{ title: '', description: '', folder: '' },
				zod4(newSkillSchema),
				{ id: 'team-skill', errors: false }
			)
		}
	};
};

export const actions: Actions = {
	rename: async ({ request, locals }) => {
		const me = userOf(locals);
		const form = await superValidate(request, zod4(teamTrialSchema), { id: 'team-rename' });
		if (!form.valid) return fail(400, { form });
		try {
			await renameTeam(me.id, form.data.teamName);
		} catch (err) {
			if (err instanceof TeamError) return setError(form, 'teamName', err.code);
			throw err;
		}
		return message(form, { kind: 'renamed' });
	},

	checkout: (event) => checkoutAction(event),

	invite: async ({ request, locals }) => {
		const me = userOf(locals);
		const form = await superValidate(request, zod4(teamInviteSchema), { id: 'team-invite' });
		if (!form.valid) return fail(400, { form });
		try {
			// Each invitation emails the address: a pause between two to the same person.
			await enforce([
				['invite_sender', me.id],
				['invite_pair', `${me.id}:${form.data.email.trim()}`]
			]);
		} catch (err) {
			if (err instanceof RateLimitError) {
				return message<InviteMessage>(form, { kind: 'limited' }, { status: 429 });
			}
			throw err;
		}
		try {
			const { invitation, teamName, hasAccount } = await inviteMember(me.id, form.data.email);
			// The invited person answers on the plan page, which lists the invitations they received.
			const url = new URL(hasAccount ? '/settings/plan' : appPaths.login, ORIGIN).href;
			await sendTeamInvitationEmail({
				to: invitation.email,
				adminName: me.name || me.email,
				teamName,
				url,
				hasAccount
			}).catch((err: unknown) => logger.error({ err }, 'team invitation email failed'));
			return message<InviteMessage>(form, {
				kind: 'invited',
				email: invitation.email,
				hasAccount
			});
		} catch (err) {
			if (err instanceof TeamError) return setError(form, 'email', err.code);
			throw err;
		}
	},

	cancelInvite: async ({ request, locals }) => {
		const me = userOf(locals);
		const form = await superValidate(request, zod4(teamInvitationSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await cancelInvitation(me.id, form.data.id);
		} catch (err) {
			return refused(err);
		}
		return { done: 'cancelled' };
	},

	remove: async ({ request, locals }) => {
		const me = userOf(locals);
		const form = await superValidate(request, zod4(teamMemberSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await removeMember(me.id, form.data.userId);
		} catch (err) {
			return refused(err);
		}
		return { done: 'removed' };
	},

	revoke: async ({ request, locals }) => {
		const me = userOf(locals);
		const form = await superValidate(request, zod4(teamMemberSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await revokeMemberConnections(me.id, form.data.userId);
		} catch (err) {
			return refused(err);
		}
		return { done: 'revoked' };
	},

	role: async ({ request, locals }) => {
		const me = userOf(locals);
		const form = await superValidate(request, zod4(teamRoleSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await setRole(me.id, form.data.userId, form.data.role);
		} catch (err) {
			return refused(err);
		}
		return { done: 'role' };
	},

	restoreNote: async ({ request, locals }) => {
		const me = userOf(locals);
		const form = await superValidate(request, zod4(trashItemSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await restoreTeamTrash(me.id, form.data.id);
		} catch (err) {
			noticeWhenSuspended(err);
			if (err instanceof LimitError) return fail(403, { teamError: 'limit' });
			if (err instanceof NoteError && err.code === 'busy') return fail(503, { teamError: 'busy' });
			if (err instanceof NoteError) return fail(404, { teamError: 'not_found' });
			return refused(err);
		}
		return { done: 'note_restored' };
	},

	retryPayment: async ({ locals }) => {
		const me = userOf(locals);
		let url: string | null;
		try {
			// With Stripe, an admin pays the open invoice, or confirms it, on Stripe's page.
			url = await teamPaymentPageUrl(me.id);
		} catch (err) {
			return refused(err);
		}
		if (url) redirect(303, url, STRIPE_PAGES);
		try {
			await retryTeamPayment(me.id);
		} catch (err) {
			return refused(err);
		}
		return { done: 'payment_recovered' };
	},

	// Development only: the team's renewal charge fails now, so its billing emails can be tested.
	failPayment: async ({ locals }) => {
		const me = userOf(locals);
		if (!devToolsEnabled) error(404, 'not_found');
		try {
			await simulateTeamFailedPayment(me.id);
		} catch (err) {
			return refused(err);
		}
		return { done: 'payment_failed' };
	},

	// An admin leaves here only when another admin stays; members leave on the plan page.
	leave: async (event) => {
		const result = await leaveAction(event);
		// This page is only for a team's admins: whoever left goes on to the plan page.
		if (!isActionFailure(result)) redirect(303, '/settings/plan');
		return result;
	},

	skill: async ({ request, locals }) => {
		const me = userOf(locals);
		const form = await superValidate(request, zod4(newSkillSchema), { id: 'team-skill' });
		if (!form.valid) return fail(400, { form });
		const mine = await teamFor(me.id);
		if (!mine || mine.role !== 'admin') error(403, 'forbidden');
		const path = `@${mine.mount}/${SKILLS_FOLDER}/${form.data.title}.md`;
		try {
			await writeNote(
				siteScope(me.id),
				path,
				skillTemplate(form.data.title, form.data.description),
				{ expectedVersion: 0 }
			);
		} catch (err) {
			noticeWhenSuspended(err);
			if (err instanceof NoteError) {
				return setError(form, 'title', err.code, err.code === 'busy' ? { status: 503 } : undefined);
			}
			throw err;
		}
		redirect(303, noteHref(path));
	}
};
