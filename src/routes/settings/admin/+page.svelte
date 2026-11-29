<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { SvelteURLSearchParams } from 'svelte/reactivity';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Activity from '@lucide/svelte/icons/activity';
	import Gauge from '@lucide/svelte/icons/gauge';
	import ScrollText from '@lucide/svelte/icons/scroll-text';
	import Search from '@lucide/svelte/icons/search';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import UserCog from '@lucide/svelte/icons/user-cog';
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
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldDescription, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { Textarea } from '@ui-sdk/svelte/textarea';
	import { m } from '#lib/paraglide/messages.js';
	import type { Question } from '#lib/confirm.ts';
	import { formatBytes, formatDate, formatDateTime } from '#lib/format.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import Checkbox from '#lib/components/ui/Checkbox.svelte';
	import InstanceSettingsForm from '#lib/components/instance/InstanceSettingsForm.svelte';
	import AccountPanel from './AccountPanel.svelte';
	import RecentSignInDialog from '#lib/components/recent-sign-in/RecentSignInDialog.svelte';
	import RecentSignInSteps from '#lib/components/recent-sign-in/RecentSignInSteps.svelte';
	import { guarded, RecentSignIn } from '#lib/components/recent-sign-in/recent-sign-in.svelte.ts';
	import { actionOn } from '#lib/action-url.ts';
	import type { AdminOutcome, AdminSection, RecentAnswer } from './+page.server';
	import {
		adminActionText,
		adminDetailsText,
		adminErrorText,
		deletionRefusalText,
		planLabel
	} from './texts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const ask = createConfirm<Question>();
	// The page's recent sign-in: the window opens when an action needs it.
	const recent = new RecentSignIn(
		untrack(() => data.freshUntil),
		untrack(() => data.freshMinutes)
	);

	const outcome = $derived(form && 'section' in form ? (form as AdminOutcome) : null);
	/** The last step of the recent sign-in, after a post without scripts. */
	const recentAnswer = $derived(form && 'recent' in form ? (form.recent as RecentAnswer) : null);
	/** Without scripts, an action refused for an old sign-in shows the steps on the page. */
	const settingsNeedSignIn = $derived(
		!!form &&
			'form' in form &&
			(form.form as { message?: { kind?: string } } | undefined)?.message?.kind === 'sign-in-again'
	);
	let hydrated = $state(false);
	onMount(() => (hydrated = true));

	let signupsOpen = $derived(data.signups.open);
	let allowText = $derived(data.signups.allow);

	function doneText(done: NonNullable<AdminOutcome['done']>): string {
		switch (done.kind) {
			case 'plan':
				return m.admin_done_plan();
			case 'suspended':
				return m.admin_done_suspended();
			case 'reactivated':
				return m.admin_done_reactivated();
			case 'sessions':
				return m.admin_done_sessions({ count: done.count });
			case 'connections':
				return m.admin_done_connections({ count: done.count });
			case 'deleted':
				return m.admin_done_deleted({ email: done.email });
			case 'signups':
				return m.admin_done_signups();
			case 'admin-added':
				return m.admin_done_admin_added({ email: done.email });
			case 'admin-removed':
				return m.admin_done_admin_removed({ email: done.email });
		}
	}

	/** Links that keep the search and the open account while paging the log, and the reverse. */
	function withParams(changes: Record<string, string | null>): string {
		const params = new SvelteURLSearchParams(page.url.search);
		for (const [key, value] of Object.entries(changes)) {
			if (value === null) params.delete(key);
			else params.set(key, value);
		}
		const query = params.toString();
		return `${resolve('/settings/admin')}${query ? `?${query}` : ''}`;
	}

	const limitValue = (value: number | null) => (value === null ? m.admin_limit_none() : value);
</script>

<svelte:head>
	<title>{m.settings_tab_admin()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

{#snippet result(section: AdminSection)}
	{#if outcome?.section === section}
		{#if outcome.done}
			<Alert kind="success" data-testid="admin-done">{doneText(outcome.done)}</Alert>
		{:else if outcome.error && outcome.codes && outcome.codes.length > 1}
			<Alert kind="error" data-testid="admin-error" title={m.admin_delete_refused()}>
				<ul class="list-disc pl-5">
					{#each outcome.codes as code (code)}<li>{deletionRefusalText(code)}</li>{/each}
				</ul>
			</Alert>
		{:else if outcome.error}
			<Alert kind="error" data-testid="admin-error">
				{outcome.codes ? deletionRefusalText(outcome.error) : adminErrorText(outcome.error)}
			</Alert>
		{/if}
	{/if}
{/snippet}

<div class="flex flex-col gap-12">
	<div class="flex flex-col gap-2">
		<p class="text-lg text-ink-soft">{m.admin_intro()}</p>
		<p class="text-ink-soft">{m.admin_reauth_line({ minutes: data.freshMinutes })}</p>
	</div>

	<!-- Without scripts there is no window: the steps of the recent sign-in show here. -->
	{#if !hydrated && (outcome?.reauth || recentAnswer || settingsNeedSignIn)}
		<Card padding="lg" class="flex flex-col gap-5" data-testid="recent-sign-in-card">
			<h2 class="flex items-center gap-3 text-2xl">
				<ShieldCheck aria-hidden="true" class="size-6 text-navy" />
				{m.instance_reauth_title()}
			</h2>
			<p class="text-lg text-ink-soft">{m.admin_reauth_dialog_body()}</p>
			<RecentSignInSteps email={data.email} hasPasskey={false} answer={recentAnswer} />
		</Card>
	{/if}

	<Card padding="lg" class="flex flex-col gap-6" data-testid="admin-accounts">
		<h2 class="flex items-center gap-3 text-2xl">
			<Users aria-hidden="true" class="size-6 text-navy" />
			{m.admin_accounts_title()}
		</h2>
		<form method="GET" class="flex flex-wrap items-end gap-3" data-testid="admin-search">
			<Field class="min-w-0 grow sm:grow-0">
				<FieldLabel>{m.admin_search_label()}</FieldLabel>
				<Input
					type="search"
					name="q"
					value={data.search.q}
					autocomplete="off"
					class="max-w-field"
				/>
			</Field>
			<Button type="submit" data-variant="secondary">
				<Search aria-hidden="true" class="size-5" />
				{m.admin_search_submit()}
			</Button>
		</form>
		{#if data.search.q}
			{#if data.search.results.length === 0}
				<p class="text-lg text-ink-muted">{m.admin_search_none()}</p>
			{:else}
				<ul class="flex flex-col gap-2" data-testid="admin-search-results">
					{#each data.search.results as found (found.id)}
						<li>
							<!-- eslint-disable svelte/no-navigation-without-resolve -- withParams uses resolve() -->
							<a
								href={withParams({ account: found.id })}
								class="text-lg break-all text-navy underline"
								aria-current={data.account?.id === found.id ? 'true' : undefined}
							>
								{found.email}
							</a>
						</li>
					{/each}
				</ul>
				{#if data.search.more}
					<p class="text-ink-muted">{m.admin_search_more({ count: data.search.limit })}</p>
				{/if}
			{/if}
		{/if}
		{@render result('accounts')}
		{#if data.account}
			{#key data.account.id}
				<AccountPanel account={data.account} planIds={data.planIds} {ask} {recent} />
			{/key}
		{/if}
	</Card>

	<Card padding="lg" class="flex flex-col gap-6" data-testid="admin-signups">
		<h2 class="flex items-center gap-3 text-2xl">
			<UserCog aria-hidden="true" class="size-6 text-navy" />
			{m.admin_signups_title()}
		</h2>
		{#if !data.signups.saved}
			<p class="text-ink-soft">{m.admin_signups_from_config()}</p>
		{/if}
		{@render result('signups')}
		<form
			method="POST"
			action={actionOn(page.url, 'signups')}
			use:enhance={guarded(recent)}
			class="flex flex-col gap-6"
		>
			<input type="hidden" name="version" value={data.signups.version} />
			<Checkbox
				name="open"
				value="on"
				bind:checked={signupsOpen}
				label={m.admin_signups_open_label()}
				description={m.admin_signups_open_hint()}
			/>
			<Field>
				<FieldLabel>{m.instance_allow_label()}</FieldLabel>
				<FieldDescription>{m.instance_allow_hint()}</FieldDescription>
				<Textarea
					name="allow"
					rows={3}
					class="min-h-24 max-w-field-long"
					placeholder="ana@example.com, @example.org"
					bind:value={allowText}
				/>
			</Field>
			<div>
				<Button type="submit" data-variant="primary" data-testid="admin-signups-save">
					{m.admin_signups_submit()}
				</Button>
			</div>
		</form>
	</Card>

	<Card padding="lg" class="flex flex-col gap-6" data-testid="admin-admins">
		<h2 class="flex items-center gap-3 text-2xl">
			<ShieldCheck aria-hidden="true" class="size-6 text-navy" />
			{m.admin_admins_title()}
		</h2>
		<p class="text-lg text-ink-soft">{m.admin_admins_body()}</p>
		{@render result('admins')}
		<ul class="flex flex-col divide-y divide-line">
			{#each data.admins as a (a.userId)}
				<li class="flex flex-wrap items-center justify-between gap-3 py-3" data-testid="admin-row">
					<div class="flex min-w-0 flex-col gap-1">
						<span class="flex flex-wrap items-center gap-2">
							<span class="text-lg font-semibold break-all">{a.email}</span>
							{#if a.you}<Badge tone="sun">{m.team_you()}</Badge>{/if}
						</span>
						<span class="text-ink-muted">
							{#if a.source === 'configuration'}
								{m.admin_admin_source_configuration()}
							{:else if a.source === 'setup'}
								{m.admin_admin_source_setup()}
							{:else if a.addedByEmail}
								{m.admin_admin_added_by({ email: a.addedByEmail, date: formatDate(a.addedAt) })}
							{:else}
								{m.admin_admin_added_on({ date: formatDate(a.addedAt) })}
							{/if}
						</span>
					</div>
					{#if a.configured}
						<span class="text-ink-muted">{m.admin_admin_configured_note()}</span>
					{:else if data.admins.length > 1}
						<form
							method="POST"
							action={actionOn(page.url, 'removeAdmin')}
							use:enhance={guarded(recent, ask, {
								title: m.admin_admin_remove_confirm_title({ email: a.email }),
								description: m.admin_admin_remove_confirm_body(),
								action: m.admin_admin_remove(),
								danger: true
							})}
						>
							<input type="hidden" name="userId" value={a.userId} />
							<Button type="submit" data-variant="secondary" data-testid="admin-remove">
								{m.admin_admin_remove()}
							</Button>
						</form>
					{/if}
				</li>
			{/each}
		</ul>
		<form
			method="POST"
			action={actionOn(page.url, 'addAdmin')}
			use:enhance={guarded(recent)}
			class="flex flex-col gap-4"
		>
			<Field>
				<FieldLabel>{m.admin_add_label()}</FieldLabel>
				<FieldDescription>{m.admin_add_hint()}</FieldDescription>
				<Input type="email" name="email" required autocomplete="off" class="max-w-field" />
			</Field>
			<div>
				<Button type="submit" data-variant="secondary" data-testid="admin-add">
					{m.admin_add_submit()}
				</Button>
			</div>
		</form>
	</Card>

	<Card padding="lg" class="flex flex-col gap-6" data-testid="admin-limits">
		<h2 class="flex items-center gap-3 text-2xl">
			<Gauge aria-hidden="true" class="size-6 text-navy" />
			{m.admin_limits_title()}
		</h2>
		{#if !data.hosted}
			<p class="text-lg text-ink-soft">{m.home_plans_self_hosted()}</p>
		{:else}
			<!-- NO_LIMITS: only shown while it is on, and only the configuration changes it. -->
			{#if data.limits.noLimits}
				<div data-testid="admin-no-limits">
					<Checkbox
						checked
						disabled
						label={m.admin_limits_switch()}
						description={m.admin_limits_from_config()}
					/>
				</div>
			{/if}
			<h3 class="text-xl">{m.admin_plans_title()}</h3>
			<ul class="grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="admin-plans">
				{#each data.limits.plans as plan (plan.id)}
					<Card as="li" shadow="none" padding="sm" class="flex flex-col gap-3">
						<div class="flex flex-wrap items-center gap-2">
							<span class="text-lg font-semibold">{planLabel(plan.id)}</span>
							{#if plan.id === data.limits.defaultPlan}
								<Badge tone="outline">{m.admin_plan_default()}</Badge>
							{/if}
						</div>
						{#if plan.price}
							<p class="text-ink-soft">
								{m.admin_plan_price({ month: plan.price.month, year: plan.price.year })}
							</p>
						{/if}
						<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
							<dt class="text-ink-soft">{m.admin_limit_notes()}</dt>
							<dd>{limitValue(plan.notes)}</dd>
							<dt class="text-ink-soft">{m.admin_limit_assistants()}</dt>
							<dd>{limitValue(plan.assistants)}</dd>
							<dt class="text-ink-soft">{m.admin_limit_history()}</dt>
							<dd>{limitValue(plan.historyDays)}</dd>
							<dt class="text-ink-soft">{m.admin_limit_shared()}</dt>
							<dd>{limitValue(plan.sharedFolders)}</dd>
							<dt class="text-ink-soft">{m.admin_limit_storage()}</dt>
							<dd>
								{plan.storageBytes === null ? m.admin_limit_none() : formatBytes(plan.storageBytes)}
							</dd>
						</dl>
					</Card>
				{/each}
				{#if data.limits.team}
					{@const team = data.limits.team}
					<Card
						as="li"
						shadow="none"
						padding="sm"
						class="flex flex-col gap-3"
						data-testid="admin-plan-team"
					>
						<span class="text-lg font-semibold">{planLabel('team')}</span>
						{#if team.price}
							<p class="text-ink-soft">
								{m.admin_plan_price_per_person({ month: team.price.month, year: team.price.year })}
							</p>
						{/if}
						<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
							<dt class="text-ink-soft">{m.admin_team_member_plan()}</dt>
							<dd>{planLabel(team.memberPlan)}</dd>
							<dt class="text-ink-soft">{m.admin_team_seats()}</dt>
							<dd>
								{team.maxSeats === null
									? m.admin_team_seats_from({ min: team.minSeats })
									: m.admin_team_seats_range({ min: team.minSeats, max: team.maxSeats })}
							</dd>
							<dt class="text-ink-soft">{m.admin_team_trial()}</dt>
							<dd>
								{team.trial
									? m.admin_team_trial_terms({ days: team.trial.days, seats: team.trial.seats })
									: m.admin_team_trial_none()}
							</dd>
							<dt class="text-ink-soft">{m.admin_team_checkout()}</dt>
							<dd>{team.checkout ? m.admin_yes() : m.admin_no()}</dd>
						</dl>
					</Card>
				{/if}
				{#if data.limits.enterprise}
					<Card
						as="li"
						shadow="none"
						padding="sm"
						class="flex flex-col gap-3"
						data-testid="admin-plan-enterprise"
					>
						<span class="text-lg font-semibold">{m.pricing_enterprise_name()}</span>
						<p class="text-ink-soft">{m.admin_plan_enterprise()}</p>
					</Card>
				{/if}
			</ul>
		{/if}
	</Card>

	<Card padding="lg" class="flex flex-col gap-6" data-testid="admin-status">
		<h2 class="flex items-center gap-3 text-2xl">
			<Activity aria-hidden="true" class="size-6 text-navy" />
			{m.admin_status_title()}
		</h2>
		{@const status = data.status}
		<dl class="grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
			<dt class="text-ink-soft">{m.admin_status_version()}</dt>
			<dd class="break-all" data-testid="admin-version">
				{status.version ?? m.admin_status_version_unknown()}
			</dd>
			<dt class="text-ink-soft">{m.admin_status_database()}</dt>
			<dd>
				{status.database.up
					? m.admin_status_database_up({ size: formatBytes(status.database.bytes ?? 0) })
					: m.admin_status_database_down()}
			</dd>
			<dt class="text-ink-soft">{m.admin_status_dump()}</dt>
			<dd data-testid="admin-last-dump">
				{status.lastDump
					? `${formatDateTime(status.lastDump.at)}, ${formatBytes(status.lastDump.bytes ?? 0)}`
					: m.admin_status_dump_none()}
			</dd>
			{#if status.counts}
				<dt class="text-ink-soft">{m.admin_status_accounts()}</dt>
				<dd>{status.counts.accounts}</dd>
				<dt class="text-ink-soft">{m.admin_status_active({ days: status.activeDays })}</dt>
				<dd>{status.counts.activeAccounts}</dd>
				<dt class="text-ink-soft">{m.admin_status_notes()}</dt>
				<dd>{status.counts.notes}</dd>
				<dt class="text-ink-soft">{m.admin_status_storage()}</dt>
				<dd>{formatBytes(status.counts.storageBytes)}</dd>
				<dt class="text-ink-soft">{m.admin_status_connections()}</dt>
				<dd>{status.counts.connections}</dd>
			{/if}
		</dl>
		<h3 class="text-xl">{m.admin_status_email_errors()}</h3>
		{#if status.emailFailures.length === 0}
			<p class="text-ink-muted">{m.admin_status_email_errors_none({ days: status.failureDays })}</p>
		{:else}
			<ul class="flex flex-col divide-y divide-line" data-testid="admin-email-errors">
				{#each status.emailFailures as f (f.id)}
					<li class="flex flex-wrap gap-x-4 gap-y-1 py-2">
						<span class="font-semibold">{f.kind}</span>
						<span class="text-ink-soft">{formatDateTime(f.at)}</span>
						<span>
							{[f.smtpCode !== null ? `SMTP ${f.smtpCode}` : null, f.errorClass]
								.filter(Boolean)
								.join(' · ')}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</Card>

	<Card padding="lg" class="flex flex-col gap-6" data-testid="admin-log">
		<div class="flex flex-col gap-2">
			<h2 class="flex items-center gap-3 text-2xl">
				<ScrollText aria-hidden="true" class="size-6 text-navy" />
				{m.admin_log_title()}
			</h2>
			<p class="text-lg text-ink-soft">{m.admin_log_body()}</p>
		</div>
		{#if data.log.rows.length === 0}
			<p class="text-lg text-ink-muted">{m.admin_log_empty()}</p>
		{:else}
			<Card padding="sm" shadow="none">
				<ul class="flex flex-col divide-y divide-line" data-testid="admin-log-rows">
					{#each data.log.rows as row (row.id)}
						{@const details = adminDetailsText(row.action, row.details)}
						<li class="flex flex-col gap-1 px-2 py-3">
							<span class="text-lg">
								<span class="font-semibold">{adminActionText(row.action)}</span>
								{#if row.targetUserId || row.targetDeleted}
									<span class="break-all">
										· {row.targetEmail ?? m.admin_log_deleted_account()}
									</span>
								{/if}
								{#if details}<span class="text-ink-soft"> · {details}</span>{/if}
							</span>
							<span class="wrap-anywhere text-ink-muted">
								{formatDateTime(row.at)} · {row.byConfiguration
									? m.admin_log_by_configuration()
									: row.byOwner
										? m.admin_log_by_owner()
										: row.byScript
											? m.admin_log_by_script()
											: (row.actorEmail ?? m.admin_log_deleted_account())}
							</span>
						</li>
					{/each}
				</ul>
			</Card>
			<!-- Plain links, so paging works without scripts; none past either end. -->
			{#if data.log.newer || data.log.older}
				<nav class="flex flex-wrap gap-3" aria-label={m.admin_log_pages()}>
					{#if data.log.newer}
						<Button data-variant="secondary">
							{#snippet render({ props })}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- withParams uses resolve() -->
								<a
									{...props}
									type={undefined}
									href={withParams({ newer: data.log.newer, older: null })}
									data-testid="admin-log-newer"
								>
									{m.admin_log_newer()}
								</a>
							{/snippet}
						</Button>
					{/if}
					{#if data.log.older}
						<Button data-variant="secondary">
							{#snippet render({ props })}
								<!-- eslint-disable svelte/no-navigation-without-resolve -- withParams uses resolve() -->
								<a
									{...props}
									type={undefined}
									href={withParams({ older: data.log.older, newer: null })}
									data-testid="admin-log-older"
								>
									{m.admin_log_older()}
								</a>
							{/snippet}
						</Button>
					{/if}
				</nav>
			{/if}
		{/if}
	</Card>

	{#if data.settings}
		<section class="flex flex-col gap-8" aria-labelledby="admin-instance">
			<div class="flex flex-col gap-3">
				<h2 id="admin-instance" class="text-3xl">{m.instance_admin_title()}</h2>
				<p class="text-xl text-ink-soft">{m.instance_admin_intro()}</p>
			</div>
			<InstanceSettingsForm
				data={data.settings}
				submitLabel={m.instance_admin_submit()}
				signups={false}
				{recent}
			/>
		</section>
	{/if}
</div>

<RecentSignInDialog {recent} email={data.email} hasPasskey={data.hasPasskey} />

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
