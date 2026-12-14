<script lang="ts">
	import { enhance as kitEnhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { formatDate, formatDateTime } from '#lib/format.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Gift from '@lucide/svelte/icons/gift';
	import Mail from '@lucide/svelte/icons/mail';
	import Settings from '@lucide/svelte/icons/settings';
	import X from '@lucide/svelte/icons/x';
	import {
		AlertDialog,
		AlertDialogBackdrop,
		AlertDialogClose,
		AlertDialogContent,
		AlertDialogDescription,
		AlertDialogTitle,
		createConfirm
	} from '@ui-sdk/svelte/alert-dialog';
	import {
		Dialog,
		DialogBackdrop,
		DialogClose,
		DialogContent,
		DialogDescription,
		DialogTitle,
		type DialogContentState
	} from '@ui-sdk/svelte/dialog';
	import { m } from '#lib/paraglide/messages.js';
	import { askFirst, type Question } from '#lib/confirm.ts';
	import { followToStripe } from '#lib/billing/leave-for-stripe.ts';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { folderName } from '#lib/notes/mount-path.ts';
	import SharedFolderIcon from '#lib/components/notes/SharedFolderIcon.svelte';
	import { offerNamesTrialAndPurchase } from '#lib/teams.ts';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import CopyField from '#lib/components/ui/CopyField.svelte';
	import { teamDoneText, teamErrorText } from '../team/texts';
	import CheckoutForm from './CheckoutForm.svelte';
	import TeamOffer from './TeamOffer.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const planName = (id: string) =>
		({ free: m.plan_name_free(), personal: m.plan_name_personal(), team: m.plan_name_team() })[
			id
		] ?? id;

	const refusal = $derived(
		form && 'teamError' in form ? teamErrorText(form.teamError as string) : null
	);
	const done = $derived(form && 'done' in form ? teamDoneText(form.done as string) : null);

	let checkoutOpen = $state(false);
	/** Without JavaScript the "Choose" links open the checkout and the team offer on the page. */
	const showCheckout = $derived(checkoutOpen || page.url.searchParams.has('checkout'));
	const teamOnPage = $derived(page.url.searchParams.has('team'));
	let teamOpen = $state(false);

	const teamTitle = $derived(
		data.team?.offer?.plans === false
			? m.team_create_title()
			: m.plan_offer_title({ plan: planName('team') })
	);

	const ask = createConfirm<Question>();

	const stateLabel = (state: 'trial' | 'active' | 'ended', endedBy: 'trial' | 'payment' | null) =>
		({
			trial: m.team_state_trial(),
			active: m.team_state_active(),
			ended: endedBy === 'payment' ? m.team_state_lapsed() : m.team_state_ended()
		})[state];

	function endedText(endedBy: 'trial' | 'payment' | null): string {
		return endedBy === 'payment' ? m.team_lapsed_member() : m.team_ended_member();
	}

	const rows = $derived(
		data.enabled
			? [
					{ label: m.plan_usage_notes(), used: data.used.notes, max: data.limits.notes },
					{
						label: m.plan_usage_assistants(),
						used: data.used.assistants,
						max: data.limits.assistants
					},
					{
						label: m.plan_usage_shared(),
						used: data.used.sharedFolders,
						max: data.limits.sharedFolders
					}
				]
			: []
	);
</script>

<svelte:head>
	<title>{m.settings_tab_plan()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<!-- The team the person belongs to: members leave it here, admins manage it on the Team tab. -->
{#snippet teamBlock(t: NonNullable<NonNullable<typeof data.team>['mine']>)}
	<section
		class="flex flex-col gap-4 border-t border-line pt-6"
		aria-labelledby="plan-team-name"
		data-testid="plan-team"
	>
		<p class="text-ink-soft">{m.plan_your_team()}</p>
		<div class="flex flex-wrap items-center gap-3">
			<h3 id="plan-team-name" class="text-2xl break-words">{t.name}</h3>
			{#if data.enabled}
				<Badge tone={t.state === 'ended' ? 'outline' : 'sun'}>
					{stateLabel(t.state, t.endedBy)}
				</Badge>
			{/if}
			<Badge tone="outline">
				{t.role === 'admin' ? m.team_role_admin() : m.team_role_member()}
			</Badge>
		</div>
		{#if data.enabled && t.state === 'trial' && t.trialEndsAt}
			<p class="text-ink-soft">{m.team_trial_ends({ date: formatDateTime(t.trialEndsAt) })}</p>
		{/if}
		{#if data.enabled && t.state === 'ended' && t.role !== 'admin'}
			<Alert kind="info" data-testid="plan-team-ended">{endedText(t.endedBy)}</Alert>
		{/if}
		<p class="text-ink-soft">{m.team_space_hint({ mount: folderName(t.path) })}</p>
		{#if t.skills.length > 0}
			<div class="flex flex-col gap-2" data-testid="plan-team-skills">
				<h4 class="text-xl">{m.team_skills_title()}</h4>
				<p class="text-ink-soft">{m.team_skills_body()}</p>
				<ul class="flex flex-col gap-1">
					{#each t.skills as skill (skill.path ?? skill.name)}
						<li>
							{#if skill.path}
								<a
									href={resolve('/(notebook)/notes/[...path]', {
										path: encodeNotePath(skill.path)
									})}
									class="text-lg font-semibold underline"
								>
									{skill.name}
								</a>
							{:else}
								<span class="text-lg font-semibold">{skill.name}</span>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/if}
		<div class="flex flex-wrap gap-3">
			<Button data-variant="secondary">
				{#snippet render({ props })}
					<a
						{...props}
						type={undefined}
						href={resolve('/(notebook)/folder/[...path]', {
							path: encodeNotePath(t.path)
						})}
					>
						<SharedFolderIcon kind="team" decorative class="size-5" />
						{m.team_open_space()}
					</a>
				{/snippet}
			</Button>
			{#if t.role === 'admin'}
				<Button data-variant="secondary">
					{#snippet render({ props })}
						<a
							{...props}
							type={undefined}
							href={resolve('/settings/team')}
							data-testid="plan-team-manage"
						>
							<Settings aria-hidden="true" class="size-5" />
							{m.plan_team_manage()}
						</a>
					{/snippet}
				</Button>
			{:else}
				<form
					method="POST"
					action="?/teamLeave"
					use:kitEnhance={askFirst(ask, {
						title: m.team_leave_confirm_title(),
						description: m.team_leave_confirm_body({ team: t.name }),
						action: m.team_leave(),
						danger: true
					})}
				>
					<Button type="submit" data-variant="ghost" data-testid="plan-team-leave">
						{m.team_leave()}
					</Button>
				</form>
			{/if}
		</div>
	</section>
{/snippet}

<!-- The way up to a team, for someone without one: a window with JavaScript, the page without. -->
{#snippet teamOption(offer: NonNullable<NonNullable<typeof data.team>['offer']>)}
	<section
		class="flex flex-col gap-4"
		id="team-offer"
		aria-labelledby="plan-offer-team-title"
		data-testid="plan-offer-team"
	>
		<h3 id="plan-offer-team-title" class="text-2xl">{teamTitle}</h3>
		<!-- The text names both ways in, so it shows only where the trial is one of them. -->
		{#if offerNamesTrialAndPurchase(offer)}
			<p class="text-lg text-ink-soft">{m.plan_team_offer_body()}</p>
		{/if}
		{#if teamOnPage}
			<TeamOffer {offer} level={4} />
		{:else if !offer.plans && !offer.mayCreate}
			<!-- Nothing to open: on this installation someone else creates teams. -->
			<p class="text-lg text-ink-muted" data-testid="team-create-closed">
				{m.team_create_closed()}
			</p>
		{:else}
			<div>
				<Button data-variant={offer.plans ? 'primary' : 'secondary'}>
					{#snippet render({ props })}
						<a
							{...props}
							type={undefined}
							href="{resolve('/settings/plan')}?team"
							data-testid="open-team-offer"
							onclick={(event) => {
								event.preventDefault();
								teamOpen = true;
							}}
						>
							{offer.plans ? m.plan_offer_choose({ plan: planName('team') }) : teamTitle}
						</a>
					{/snippet}
				</Button>
			</div>
		{/if}
	</section>
{/snippet}

<div class="flex flex-col gap-10">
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

	{#if data.team && data.team.invitations.length > 0}
		<section class="flex flex-col gap-6" aria-labelledby="team-received">
			<h2 id="team-received" class="flex items-center gap-3 text-3xl">
				<Mail aria-hidden="true" class="size-7 text-navy" />
				{m.team_received_title()}
			</h2>
			<ul class="flex flex-col gap-4">
				{#each data.team.invitations as inv (inv.id)}
					<Card
						as="li"
						class="flex flex-wrap items-center justify-between gap-4"
						data-testid="team-invitation"
					>
						<div class="flex min-w-0 flex-col gap-2">
							<span class="text-xl font-semibold break-words">
								{m.team_received_body({ inviter: inv.invitedBy ?? '—', team: inv.teamName })}
							</span>
							{#if inv.ended}
								<span class="text-ink-muted">{m.team_received_ended()}</span>
							{/if}
						</div>
						<div class="flex flex-wrap gap-2">
							<form method="POST" action="?/teamAccept" use:kitEnhance>
								<input type="hidden" name="id" value={inv.id} />
								<Button
									data-variant="primary"
									type="submit"
									disabled={inv.ended || data.team.mine !== null}
								>
									{m.team_accept()}
								</Button>
							</form>
							<form method="POST" action="?/teamDecline" use:kitEnhance>
								<input type="hidden" name="id" value={inv.id} />
								<Button type="submit" data-variant="ghost">{m.team_decline()}</Button>
							</form>
						</div>
					</Card>
				{/each}
			</ul>
		</section>
	{/if}

	{#if !data.enabled}
		<Card padding="lg" class="flex flex-col gap-6" data-testid="plan-card">
			<h2 class="text-3xl">{m.settings_tab_plan()}</h2>
			<p class="text-xl">{m.plan_self_hosted()}</p>
			{#if data.team?.mine}
				{@render teamBlock(data.team.mine)}
			{:else if data.team?.offer}
				<div class="border-t border-line pt-6">{@render teamOption(data.team.offer)}</div>
			{/if}
		</Card>
	{:else}
		{@const offers = data.offers}
		{@const teamOffer = data.team?.offer ?? null}
		<Card padding="lg" class="flex flex-col gap-6" data-testid="plan-card">
			<div class="flex flex-wrap items-center gap-3">
				<h2 class="text-3xl">{planName(data.plan.id)}</h2>
				<Badge tone="sun">{m.plan_current()}</Badge>
			</div>
			<ul class="flex flex-col gap-4">
				{#each rows as row (row.label)}
					<li class="flex flex-col gap-2">
						<div class="flex justify-between text-lg">
							<span>{row.label}</span>
							<span class="font-semibold" data-testid="usage-{row.label}">
								{row.max === null
									? m.plan_used_unlimited({ used: row.used })
									: m.plan_used_of({ used: row.used, max: row.max })}
							</span>
						</div>
						{#if row.max !== null}
							<div class="h-2 overflow-hidden rounded-check bg-wash">
								<div
									class={['h-full', row.used >= row.max ? 'bg-danger' : 'bg-navy']}
									style:width="{Math.min(100, (row.used / Math.max(row.max, 1)) * 100)}%"
								></div>
							</div>
						{/if}
					</li>
				{/each}
			</ul>
			<p class="text-ink-soft">
				{data.limits.historyDays === null
					? m.plan_history_all()
					: m.plan_history_days({ days: data.limits.historyDays })}
			</p>
			<p class="text-ink-soft">{m.plan_never_deleted()}</p>
			{#if data.billing}
				{@const b = data.billing}
				<div class="flex flex-col gap-3" data-testid="billing">
					{#if b.status === 'past_due' && b.graceEnd}
						<Alert kind="error">{m.plan_past_due({ date: formatDate(b.graceEnd) })}</Alert>
						{#if b.confirm}
							<p class="text-lg" data-testid="billing-confirm">{m.plan_payment_confirm()}</p>
						{/if}
						<form method="POST" action="?/retry" use:kitEnhance={followToStripe}>
							<Button data-variant="primary" type="submit" data-testid="billing-retry">
								{m.plan_retry()}
							</Button>
						</form>
					{:else if b.status === 'paused' && b.pausedUntil}
						<p class="text-lg">{m.plan_paused({ date: formatDate(b.pausedUntil) })}</p>
						<form method="POST" action="?/resume" use:kitEnhance>
							<Button type="submit" data-variant="secondary">{m.plan_resume()}</Button>
						</form>
					{:else if b.cancelled}
						<p class="text-lg">{m.plan_cancelled_until({ date: formatDate(b.periodEnd) })}</p>
						<form method="POST" action="?/keep" use:kitEnhance>
							<Button type="submit" data-variant="secondary" data-testid="billing-keep">
								{m.plan_keep()}
							</Button>
						</form>
					{:else if b.pauseFrom && b.pauseUntil}
						<p class="text-lg">
							{m.plan_pause_planned({
								date: formatDate(b.pauseFrom),
								until: formatDate(b.pauseUntil)
							})}
						</p>
						<form method="POST" action="?/keep" use:kitEnhance>
							<Button type="submit" data-variant="secondary">{m.plan_keep()}</Button>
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
			{#if data.plan.fromTeam !== null}
				<p class="text-ink-soft" data-testid="plan-from-team">
					{m.plan_from_team({ team: data.plan.fromTeam })}
				</p>
			{/if}
			{#if data.canCancel && !data.billing?.cancelled}
				<div>
					<Button data-variant="ghost">
						{#snippet render({ props })}
							<a
								{...props}
								type={undefined}
								href={resolve('/settings/plan/cancel')}
								data-testid="plan-cancel"
							>
								{m.plan_cancel()}
							</a>
						{/snippet}
					</Button>
				</div>
			{/if}

			{#if data.team?.mine}
				{@render teamBlock(data.team.mine)}
			{/if}

			{#if offers.length > 0 || teamOffer}
				<div class="flex flex-col gap-8 border-t border-line pt-6" data-testid="plan-upgrade">
					{#each offers as offer (offer)}
						<section
							class="flex flex-col gap-4"
							aria-labelledby="plan-offer-{offer}-title"
							data-testid="plan-offer-{offer}"
						>
							<h3 id="plan-offer-{offer}-title" class="text-2xl">
								{m.plan_offer_title({ plan: planName(offer) })}
							</h3>
							<p class="text-lg text-ink-soft">{m.plan_offer_body()}</p>
							{#if !showCheckout}
								<div>
									<Button data-variant="primary">
										{#snippet render({ props })}
											<a
												{...props}
												type={undefined}
												href="{resolve('/settings/plan')}?checkout"
												data-testid="open-checkout"
												onclick={(event) => {
													event.preventDefault();
													checkoutOpen = true;
												}}
											>
												{m.plan_offer_choose({ plan: planName(offer) })}
											</a>
										{/snippet}
									</Button>
								</div>
							{:else}
								<CheckoutForm data={data.form} plan={offer} payments={data.payments} />
							{/if}
						</section>
					{/each}
					{#if teamOffer}
						{@render teamOption(teamOffer)}
					{/if}
				</div>
			{/if}
		</Card>

		{#if data.devTools && data.billing?.status === 'active'}
			<Card padding="lg" class="flex flex-col gap-4 border-dashed" data-testid="dev-tools">
				<h2 class="text-2xl">{m.plan_dev_title()}</h2>
				<p class="text-ink-soft">{m.plan_dev_body()}</p>
				<form method="POST" action="?/failPayment" use:kitEnhance>
					<Button type="submit" data-variant="secondary" data-testid="dev-fail-payment">
						{m.plan_dev_fail()}
					</Button>
				</form>
			</Card>
		{/if}

		{#if data.limits.perInvite > 0}
			<Card padding="lg" class="flex flex-col gap-4" data-testid="plan-invite">
				<h2 class="flex items-center gap-3 text-2xl">
					<Gift aria-hidden="true" class="size-6 text-navy" />
					{m.plan_invite_title()}
				</h2>
				<p class="text-lg text-ink-soft">
					{m.plan_invite_body({ notes: data.limits.perInvite, max: data.limits.notesMax ?? 0 })}
				</p>
				<CopyField value={data.inviteUrl} label={m.plan_invite_link()} class="max-w-field-long" />
				<p class="text-ink-muted">{m.plan_invite_count({ count: data.acceptedInvites })}</p>
			</Card>
		{/if}
	{/if}
</div>

{#if data.team?.offer && !teamOnPage}
	{@const offer = data.team.offer}
	<Dialog bind:open={teamOpen}>
		<DialogBackdrop />
		<!-- The content leaves the page when it closes: each opening starts fresh forms. -->
		<DialogContent data-testid="team-offer-dialog">
			<DialogTitle>{teamTitle}</DialogTitle>
			{#if offerNamesTrialAndPurchase(offer)}
				<DialogDescription>{m.plan_team_offer_body()}</DialogDescription>
			{/if}
			<TeamOffer {offer} level={3} />
			<DialogClose data-variant="icon" aria-label={m.common_close()}>
				<X aria-hidden="true" />
			</DialogClose>
		</DialogContent>
	</Dialog>
{/if}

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
