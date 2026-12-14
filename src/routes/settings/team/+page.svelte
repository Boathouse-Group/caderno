<script lang="ts">
	import { enhance as kitEnhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Download from '@lucide/svelte/icons/download';
	import Pencil from '@lucide/svelte/icons/pencil';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import UserPlus from '@lucide/svelte/icons/user-plus';
	import Users from '@lucide/svelte/icons/users';
	import {
		AlertDialog,
		AlertDialogBackdrop,
		AlertDialogClose,
		AlertDialogContent,
		AlertDialogDescription,
		AlertDialogTitle,
		createConfirm
	} from '@ui-sdk/svelte/alert-dialog';
	import type { DialogContentState } from '@ui-sdk/svelte/dialog';
	import { m } from '#lib/paraglide/messages.js';
	import { askFirst, type Question } from '#lib/confirm.ts';
	import { followToStripe } from '#lib/billing/leave-for-stripe.ts';
	import { formatDate, formatDateTime } from '#lib/format.ts';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { folderName } from '#lib/notes/mount-path.ts';
	import { noteName } from '#lib/notes/tree.ts';
	import SharedFolderIcon from '#lib/components/notes/SharedFolderIcon.svelte';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import TeamCheckoutForm from './TeamCheckoutForm.svelte';
	import TeamInviteForm from './TeamInviteForm.svelte';
	import PathChange from '#lib/components/PathChange.svelte';
	import TeamNameForm from './TeamNameForm.svelte';
	import TeamSkillForm from './TeamSkillForm.svelte';
	import { teamDoneText, teamErrorText, teamEventText } from './texts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const refusal = $derived(
		form && 'teamError' in form ? teamErrorText(form.teamError as string) : null
	);
	const done = $derived(form && 'done' in form ? teamDoneText(form.done as string) : null);

	const stateLabel = (state: 'trial' | 'active' | 'ended', endedBy: 'trial' | 'payment' | null) =>
		({
			trial: m.team_state_trial(),
			active: m.team_state_active(),
			ended: endedBy === 'payment' ? m.team_state_lapsed() : m.team_state_ended()
		})[state];

	function endedText(admin: boolean, endedBy: 'trial' | 'payment' | null): string {
		if (endedBy === 'payment') return admin ? m.team_lapsed_admin() : m.team_lapsed_member();
		return admin ? m.team_ended_admin() : m.team_ended_member();
	}

	const ask = createConfirm<Question>();
</script>

<svelte:head>
	<title>{m.settings_tab_team()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<!-- Only a team's admins reach this page; the load sends everyone else to the plan page. -->
<div class="flex flex-col gap-12">
	<p class="text-lg text-ink-soft">{m.team_intro()}</p>

	{#if refusal}
		<Alert kind="error" data-testid="team-refusal">{refusal}</Alert>
	{/if}
	{#if done}
		<Alert kind="success" data-testid="team-done">{done}</Alert>
	{/if}
	{#if page.url.searchParams.get('payment') === 'pending'}
		<Alert kind="info" data-testid="payment-pending">{m.plan_checkout_pending()}</Alert>
	{:else if page.url.searchParams.get('payment') === 'refused'}
		<Alert kind="info" data-testid="payment-refused">{m.plan_checkout_refused()}</Alert>
	{/if}

	{#if data.team}
		{@const team = data.team}
		<Card padding="lg" class="flex flex-col gap-6" data-testid="team-card">
			<div class="flex flex-wrap items-center gap-3">
				<h2 class="text-3xl break-words">{team.name}</h2>
				{#if data.plans}
					<Badge tone={team.state === 'ended' ? 'outline' : 'sun'}>
						{stateLabel(team.state, team.endedBy)}
					</Badge>
				{/if}
				<Badge tone="outline">
					{team.role === 'admin' ? m.team_role_admin() : m.team_role_member()}
				</Badge>
			</div>
			<p class="text-lg" data-testid="team-seats">
				{team.seats === null
					? m.team_people_used({ used: team.seatsUsed })
					: m.team_seats_used({ used: team.seatsUsed, seats: team.seats })}
			</p>
			{#if team.state === 'trial' && team.trialEndsAt}
				<p class="text-ink-soft">
					{m.team_trial_ends({ date: formatDateTime(team.trialEndsAt) })}
				</p>
			{/if}
			{#if team.state === 'ended'}
				<Alert kind="info" data-testid="team-ended">
					{endedText(team.role === 'admin', team.endedBy)}
				</Alert>
			{/if}
			<p class="text-ink-soft">{m.team_space_hint({ mount: folderName(team.path) })}</p>
			<div class="flex flex-wrap gap-3">
				<Button data-variant="secondary">
					{#snippet render({ props })}
						<a
							{...props}
							type={undefined}
							href={resolve('/(notebook)/folder/[...path]', {
								path: encodeNotePath(team.path)
							})}
						>
							<SharedFolderIcon kind="team" decorative class="size-5" />
							{m.team_open_space()}
						</a>
					{/snippet}
				</Button>
				<form
					method="POST"
					action="?/leave"
					use:kitEnhance={askFirst(ask, {
						title: m.team_leave_confirm_title(),
						description: m.team_leave_confirm_body({ team: team.name }),
						action: m.team_leave(),
						danger: true
					})}
				>
					<Button type="submit" data-variant="ghost">{m.team_leave()}</Button>
				</form>
			</div>
		</Card>

		<Card padding="lg" class="flex flex-col gap-6" data-testid="team-skills">
			<h2 class="flex items-center gap-3 text-2xl">
				<Sparkles aria-hidden="true" class="size-6 text-navy" />
				{m.team_skills_title()}
			</h2>
			<p class="text-lg text-ink-soft">{m.team_skills_body()}</p>
			{#if data.skills.length === 0}
				<p class="text-lg text-ink-muted">{m.team_skills_empty()}</p>
			{:else}
				<ul class="flex flex-col gap-3">
					{#each data.skills as skill (skill.path)}
						<li class="flex flex-col gap-1">
							{#if skill.path}
								<a
									href={resolve('/(notebook)/notes/[...path]', {
										path: encodeNotePath(skill.path)
									})}
									class="text-xl font-semibold underline"
								>
									{skill.name}
								</a>
							{:else}
								<span class="text-xl font-semibold">{skill.name}</span>
							{/if}
							<span class="text-ink-soft">{skill.description}</span>
						</li>
					{/each}
				</ul>
			{/if}
			{#if data.admin && team.state !== 'ended'}
				<TeamSkillForm data={data.admin.skillForm} />
			{/if}
		</Card>

		<section class="flex flex-col gap-6" aria-labelledby="team-members">
			<h2 id="team-members" class="flex items-center gap-3 text-3xl">
				<Users aria-hidden="true" class="size-7 text-navy" />
				{m.team_members_title()}
			</h2>
			<ul class="flex flex-col gap-4">
				{#each data.members as member (member.userId)}
					<Card as="li" class="flex flex-col gap-4" data-testid="team-member">
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-xl font-semibold break-words">
								{member.name ?? m.team_member_unnamed()}
							</span>
							{#if member.you}<Badge tone="sun">{m.team_you()}</Badge>{/if}
							<Badge tone={member.role === 'admin' ? 'navy' : 'outline'}>
								{member.role === 'admin' ? m.team_role_admin() : m.team_role_member()}
							</Badge>
						</div>
						<div class="flex flex-wrap gap-x-4 gap-y-1 text-ink-soft">
							{#if member.email}<span class="break-all">{member.email}</span>{/if}
							<span>{m.team_joined({ date: formatDateTime(member.joinedAt) })}</span>
							{#if member.connectionsRevokedAt}
								<span>
									{m.team_revoked_at({ date: formatDateTime(member.connectionsRevokedAt) })}
								</span>
							{/if}
						</div>
						{#if data.admin}
							<div class="flex flex-wrap gap-2">
								<form method="POST" action="?/role" use:kitEnhance>
									<input type="hidden" name="userId" value={member.userId} />
									<input
										type="hidden"
										name="role"
										value={member.role === 'admin' ? 'member' : 'admin'}
									/>
									<Button type="submit" data-variant="secondary">
										{member.role === 'admin' ? m.team_make_member() : m.team_make_admin()}
									</Button>
								</form>
								<form
									method="POST"
									action="?/revoke"
									use:kitEnhance={askFirst(ask, {
										title: m.team_revoke_confirm_title(),
										description: m.team_revoke_confirm_body({
											name: member.name ?? m.team_member_unnamed()
										}),
										action: m.team_revoke(),
										danger: true
									})}
								>
									<input type="hidden" name="userId" value={member.userId} />
									<Button type="submit" data-variant="secondary">
										<ShieldCheck aria-hidden="true" class="size-5" />
										{m.team_revoke()}
									</Button>
								</form>
								{#if !member.you}
									<form
										method="POST"
										action="?/remove"
										use:kitEnhance={askFirst(ask, {
											title: m.team_remove_confirm_title(),
											description: m.team_remove_confirm_body({
												name: member.name ?? m.team_member_unnamed()
											}),
											action: m.team_remove(),
											danger: true
										})}
									>
										<input type="hidden" name="userId" value={member.userId} />
										<Button type="submit" data-variant="danger">{m.team_remove()}</Button>
									</form>
								{/if}
							</div>
							<p class="text-ink-muted" data-testid="team-revoke-note">{m.team_revoke_note()}</p>
						{/if}
					</Card>
				{/each}
			</ul>
		</section>

		{#if data.admin}
			{@const admin = data.admin}
			<Card padding="lg" class="flex flex-col gap-6" data-testid="team-rename">
				<h2 class="flex items-center gap-3 text-2xl">
					<Pencil aria-hidden="true" class="size-6 text-navy" />
					{m.team_rename_title()}
				</h2>
				<p class="text-lg text-ink-soft">{m.team_rename_body()}</p>
				<TeamNameForm data={admin.renameForm} kind="rename" submitLabel={m.team_rename_submit()} />
			</Card>

			<Card padding="lg" class="flex flex-col gap-6">
				<h2 class="flex items-center gap-3 text-2xl">
					<UserPlus aria-hidden="true" class="size-6 text-navy" />
					{m.team_invite_title()}
				</h2>
				{#if team.state === 'ended'}
					<p class="text-lg text-ink-muted">{m.team_error_ended()}</p>
				{:else if team.seats !== null && team.seatsUsed >= team.seats}
					<p class="text-lg text-ink-muted" data-testid="team-full">{m.team_invite_full()}</p>
				{:else}
					<TeamInviteForm data={admin.inviteForm} />
				{/if}
				{#if admin.invitations.length > 0}
					<h3 class="text-xl">{m.team_invitations_title()}</h3>
					<ul class="flex flex-col gap-3">
						{#each admin.invitations as inv (inv.id)}
							<li
								class="flex flex-wrap items-center justify-between gap-3"
								data-testid="team-pending"
							>
								<Badge tone="outline">{inv.email}</Badge>
								<form method="POST" action="?/cancelInvite" use:kitEnhance>
									<input type="hidden" name="id" value={inv.id} />
									<Button type="submit" data-variant="ghost">{m.team_invitation_cancel()}</Button>
								</form>
							</li>
						{/each}
					</ul>
				{/if}
			</Card>

			<!-- Without a checkout, the card only shows the billing of a team that has one. -->
			{#if data.plans && (data.checkout || team.billing)}
				<Card padding="lg" class="flex flex-col gap-6" data-testid="team-plan-card">
					<h2 class="flex items-center gap-3 text-2xl">
						<CreditCard aria-hidden="true" class="size-6 text-navy" />
						{m.team_plan_title()}
					</h2>
					{#if team.billing}
						{@const b = team.billing}
						<div class="flex flex-col gap-3" data-testid="team-billing">
							{#if b.status === 'past_due' && b.graceEnd}
								<Alert kind="error">{m.team_past_due({ date: formatDate(b.graceEnd) })}</Alert>
								{#if b.confirm}
									<p class="text-lg" data-testid="team-billing-confirm">
										{m.plan_payment_confirm()}
									</p>
								{/if}
								<form method="POST" action="?/retryPayment" use:kitEnhance={followToStripe}>
									<Button data-variant="primary" type="submit" data-testid="team-billing-retry">
										{m.plan_retry()}
									</Button>
								</form>
							{:else}
								<p class="text-lg">
									{b.interval === 'year'
										? m.plan_billing_year({ date: formatDate(b.periodEnd) })
										: m.plan_billing_month({ date: formatDate(b.periodEnd) })}
								</p>
							{/if}
						</div>
					{/if}
					{#if data.checkout}
						<p class="text-lg text-ink-soft">
							{team.state === 'active'
								? m.team_plan_body_active()
								: team.endedBy === 'payment'
									? m.team_plan_body_lapsed()
									: m.team_plan_body_trial()}
						</p>
						<TeamCheckoutForm
							data={data.checkoutForm}
							creating={false}
							seatRange={data.seatRange}
							seatChange={data.seatChange}
							payments={data.payments}
						/>
					{/if}
				</Card>
				{#if data.devTools && team.billing?.status === 'active'}
					<Card padding="lg" class="flex flex-col gap-4 border-dashed" data-testid="team-dev-tools">
						<h2 class="text-2xl">{m.plan_dev_title()}</h2>
						<p class="text-ink-soft">{m.team_dev_body()}</p>
						<form method="POST" action="?/failPayment" use:kitEnhance>
							<Button type="submit" data-variant="secondary" data-testid="team-dev-fail-payment">
								{m.plan_dev_fail()}
							</Button>
						</form>
					</Card>
				{/if}
			{/if}

			<Card padding="lg" class="flex flex-col gap-6">
				<h2 class="flex items-center gap-3 text-2xl">
					<Download aria-hidden="true" class="size-6 text-navy" />
					{m.team_export_title()}
				</h2>
				<p class="text-lg text-ink-soft">{m.team_export_body()}</p>
				{#if page.url.searchParams.get('export') === 'limited'}
					<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
				{/if}
				<div class="flex flex-wrap gap-3">
					<form method="POST" action={resolve('/settings/team/space.zip')}>
						<Button type="submit" data-variant="secondary" data-testid="team-export-space">
							{m.team_export_space()}
						</Button>
					</form>
					<form method="POST" action={resolve('/settings/team/audit.csv')}>
						<Button type="submit" data-variant="secondary" data-testid="team-export-audit">
							{m.team_export_audit()}
						</Button>
					</form>
				</div>
			</Card>

			<Card padding="lg" class="flex flex-col gap-6" data-testid="team-trash">
				<h2 class="flex items-center gap-3 text-2xl">
					<Trash2 aria-hidden="true" class="size-6 text-navy" />
					{m.team_trash_title()}
				</h2>
				<p class="text-lg text-ink-soft">{m.team_trash_body()}</p>
				{#if team.state === 'ended'}
					<p class="text-lg text-ink-muted">{m.team_trash_ended()}</p>
				{/if}
				{#if admin.trash.length === 0}
					<p class="text-lg text-ink-muted">{m.team_trash_empty()}</p>
				{:else}
					<ul class="flex flex-col gap-3">
						{#each admin.trash as item (item.id)}
							<li
								class="flex flex-wrap items-center justify-between gap-3"
								data-testid="team-trash-item"
							>
								<div class="flex min-w-0 flex-col gap-1">
									<span class="text-xl font-semibold break-words">{noteName(item.path)}</span>
									<span class="break-words text-ink-soft">{item.path}</span>
									<span class="text-ink-muted">
										{m.trash_deleted({
											when: formatDateTime(item.deletedAt),
											who: item.deletedBy
												? item.via
													? m.team_trash_via({ name: item.deletedBy, via: item.via })
													: item.deletedBy
												: '—'
										})}
									</span>
								</div>
								{#if team.state !== 'ended'}
									<form method="POST" action="?/restoreNote" use:kitEnhance>
										<input type="hidden" name="id" value={item.id} />
										<Button type="submit" data-variant="secondary">
											<RotateCcw aria-hidden="true" class="size-5" />
											{m.trash_restore()}
										</Button>
									</form>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			</Card>

			<section class="flex flex-col gap-6" aria-labelledby="team-audit">
				<div class="flex flex-col gap-2">
					<h2 id="team-audit" class="text-3xl">{m.team_audit_title()}</h2>
					<p class="text-lg text-ink-soft">{m.team_audit_body()}</p>
				</div>
				{#if admin.events.length === 0}
					<p class="text-lg text-ink-muted">{m.team_audit_empty()}</p>
				{:else}
					<Card padding="sm" shadow="none">
						<ul class="flex flex-col divide-y divide-line" data-testid="team-audit">
							{#each admin.events as e (e.id)}
								<li class="flex flex-col gap-1 px-2 py-3">
									<span class="text-lg">
										<span class="font-semibold">{teamEventText(e.kind, e.accountDeleted)}</span>
										{#if e.subject}
											<span class="break-all">
												<PathChange from={e.previousPath} to={e.subject} />
											</span>
										{/if}
									</span>
									<span class="text-ink-muted">
										{formatDateTime(e.at)} · {e.system ? m.team_audit_system() : (e.actor ?? '—')}
										{#if !e.system}
											· {e.via ? m.team_audit_via({ name: e.via }) : m.team_audit_site()}
										{/if}
									</span>
								</li>
							{/each}
						</ul>
					</Card>
				{/if}
			</section>
		{/if}
	{/if}
</div>

<AlertDialog controller={ask.controller}>
	<AlertDialogBackdrop />
	<AlertDialogContent data-testid="confirm-dialog">
		{#snippet children(state: DialogContentState<Question>)}
			<AlertDialogTitle>{state.payload?.title}</AlertDialogTitle>
			<AlertDialogDescription>{state.payload?.description}</AlertDialogDescription>
			<div class="flex flex-wrap gap-3">
				<AlertDialogClose data-variant="secondary">{m.common_cancel()}</AlertDialogClose>
				<AlertDialogClose
					value="confirm"
					data-variant={state.payload?.danger ? 'danger' : 'primary'}
				>
					{state.payload?.action}
				</AlertDialogClose>
			</div>
		{/snippet}
	</AlertDialogContent>
</AlertDialog>
