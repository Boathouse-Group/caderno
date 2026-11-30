<script lang="ts">
	import { enhance } from '$app/forms';
	import Ban from '@lucide/svelte/icons/ban';
	import LogOut from '@lucide/svelte/icons/log-out';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Unplug from '@lucide/svelte/icons/unplug';
	import { m } from '#lib/paraglide/messages.js';
	import type { Question } from '#lib/confirm.ts';
	import {
		guarded,
		type RecentSignIn
	} from '#lib/components/recent-sign-in/recent-sign-in.svelte.ts';
	import { formatBytes, formatDate } from '#lib/format.ts';
	import Badge from '#lib/components/ui/Badge.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldDescription, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { page } from '$app/state';
	import { actionOn } from '#lib/action-url.ts';
	import { planLabel } from './texts';
	import type { PageData } from './$types';

	interface Props {
		account: NonNullable<PageData['account']>;
		/** The plans an admin can give; empty without plans. */
		planIds: string[];
		ask: (question: Question) => Promise<boolean>;
		/** Every action waits for a recent sign-in first. */
		recent: RecentSignIn;
	}

	let { account, planIds, ask, recent }: Props = $props();

	let chosenPlan = $derived(account.plan?.id ?? planIds[0] ?? '');

	const planText = $derived.by(() => {
		const plan = account.plan;
		if (!plan) return null;
		const name = planLabel(plan.id);
		if (plan.fromTeam) return m.admin_account_plan_team({ plan: name });
		if (plan.endsAt)
			return m.admin_account_plan_until({ plan: name, date: formatDate(plan.endsAt) });
		return name;
	});

	/** The current end of a plan set by hand, as the date field writes it; empty for none. */
	const endsOn = $derived(
		account.plan?.byAdmin && account.plan.endsAt
			? new Date(account.plan.endsAt).toISOString().slice(0, 10)
			: ''
	);

	/** Tomorrow, the earliest end a plan can be given. */
	const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
</script>

<Card padding="lg" class="flex flex-col gap-6" data-testid="admin-account">
	<div class="flex flex-wrap items-center gap-3">
		<h3 class="text-2xl break-all" data-testid="admin-account-email">{account.email}</h3>
		{#if account.suspendedAt}
			<Badge tone="danger">
				{m.admin_account_suspended({ date: formatDate(account.suspendedAt) })}
			</Badge>
		{:else}
			<Badge tone="outline">{m.admin_account_active()}</Badge>
		{/if}
		{#if account.admin}<Badge tone="navy">{m.team_role_admin()}</Badge>{/if}
	</div>
	<p class="text-ink-soft">{m.admin_account_joined({ date: formatDate(account.createdAt) })}</p>

	<dl class="grid grid-cols-2 gap-4 sm:grid-cols-4" data-testid="admin-account-counts">
		<div class="flex flex-col gap-1">
			<dt class="text-ink-soft">{m.admin_account_notes()}</dt>
			<dd class="text-xl font-semibold">{account.notes}</dd>
		</div>
		<div class="flex flex-col gap-1">
			<dt class="text-ink-soft">{m.admin_account_storage()}</dt>
			<dd class="text-xl font-semibold">{formatBytes(account.storageBytes)}</dd>
		</div>
		<div class="flex flex-col gap-1">
			<dt class="text-ink-soft">{m.admin_account_connections()}</dt>
			<dd class="text-xl font-semibold">{account.connections}</dd>
		</div>
		<div class="flex flex-col gap-1">
			<dt class="text-ink-soft">{m.admin_account_sessions()}</dt>
			<dd class="text-xl font-semibold">{account.sessions}</dd>
		</div>
	</dl>

	{#if account.plan && planText}
		<div class="flex flex-col gap-2">
			<h4 class="text-xl">{m.admin_account_plan()}</h4>
			<p class="text-lg" data-testid="admin-account-plan">{planText}</p>
			{#if account.plan.unlimited === 'admin'}
				<p class="text-ink-soft">{m.admin_account_unlimited_admin()}</p>
			{:else if account.plan.unlimited === 'everyone'}
				<p class="text-ink-soft">{m.admin_account_unlimited_everyone()}</p>
			{/if}
		</div>

		<form
			method="POST"
			action={actionOn(page.url, 'setPlan')}
			use:enhance={guarded(recent)}
			class="flex flex-col gap-5"
		>
			<input type="hidden" name="userId" value={account.id} />
			<fieldset class="flex flex-col gap-3">
				<!-- The heading above names the plan; the group keeps its name for screen readers. -->
				<legend class="sr-only">{m.admin_plan_label()}</legend>
				<div class="grid max-w-choices gap-3 sm:grid-cols-3">
					{#each planIds as id (id)}
						<RadioCard name="plan" value={id} bind:group={chosenPlan} title={planLabel(id)} />
					{/each}
				</div>
			</fieldset>
			<Field>
				<FieldLabel>{m.admin_plan_ends_label()}</FieldLabel>
				<FieldDescription>{m.admin_plan_ends_hint()}</FieldDescription>
				<Input type="date" name="endsOn" min={tomorrow} value={endsOn} class="max-w-field" />
			</Field>
			<div>
				<Button type="submit" data-variant="secondary" data-testid="admin-set-plan">
					{m.admin_plan_submit()}
				</Button>
			</div>
		</form>
	{/if}

	<div class="flex flex-wrap gap-3">
		{#if account.suspendedAt}
			<form method="POST" action={actionOn(page.url, 'reactivate')} use:enhance={guarded(recent)}>
				<input type="hidden" name="userId" value={account.id} />
				<Button type="submit" data-variant="primary" data-testid="admin-reactivate">
					<RotateCcw aria-hidden="true" class="size-5" />
					{m.admin_reactivate()}
				</Button>
			</form>
		{:else if !account.admin}
			<form
				method="POST"
				action={actionOn(page.url, 'suspend')}
				use:enhance={guarded(recent, ask, {
					title: m.admin_suspend_confirm_title({ email: account.email }),
					description: m.admin_suspend_confirm_body(),
					action: m.admin_suspend(),
					danger: true
				})}
			>
				<input type="hidden" name="userId" value={account.id} />
				<Button type="submit" data-variant="secondary" data-testid="admin-suspend">
					<Ban aria-hidden="true" class="size-5" />
					{m.admin_suspend()}
				</Button>
			</form>
		{/if}
		<form
			method="POST"
			action={actionOn(page.url, 'endSessions')}
			use:enhance={guarded(recent, ask, {
				title: m.admin_end_sessions_confirm_title({ email: account.email }),
				description: m.admin_end_sessions_confirm_body(),
				action: m.admin_end_sessions(),
				danger: true
			})}
		>
			<input type="hidden" name="userId" value={account.id} />
			<Button type="submit" data-variant="secondary" data-testid="admin-end-sessions">
				<LogOut aria-hidden="true" class="size-5" />
				{m.admin_end_sessions()}
			</Button>
		</form>
		<form
			method="POST"
			action={actionOn(page.url, 'revokeConnections')}
			use:enhance={guarded(recent, ask, {
				title: m.admin_revoke_confirm_title({ email: account.email }),
				description: m.admin_revoke_confirm_body(),
				action: m.admin_revoke(),
				danger: true
			})}
		>
			<input type="hidden" name="userId" value={account.id} />
			<Button type="submit" data-variant="secondary" data-testid="admin-revoke">
				<Unplug aria-hidden="true" class="size-5" />
				{m.admin_revoke()}
			</Button>
		</form>
	</div>

	<!-- Deleting asks twice: the account's email typed here, then the confirmation. -->
	<form
		method="POST"
		action={actionOn(page.url, 'deleteAccount')}
		class="flex flex-col gap-4 border-t border-line pt-6"
		use:enhance={guarded(recent, ask, {
			title: m.admin_delete_confirm_title({ email: account.email }),
			description: m.admin_delete_confirm_body(),
			action: m.admin_delete_submit(),
			danger: true
		})}
	>
		<h4 class="flex items-center gap-2 text-xl">
			<Trash2 aria-hidden="true" class="size-5 text-danger" />
			{m.admin_delete_title()}
		</h4>
		<p class="text-ink-soft">{m.admin_delete_body()}</p>
		<!-- The deletion script's own line, in English like the script. -->
		{#if account.sharedFolders}
			<p class="font-semibold" lang="en" data-testid="admin-delete-shared">
				{account.sharedFolders}
			</p>
		{/if}
		<input type="hidden" name="userId" value={account.id} />
		<Field>
			<FieldLabel>{m.admin_delete_email_label()}</FieldLabel>
			<Input type="email" name="email" required autocomplete="off" class="max-w-field" />
		</Field>
		<div>
			<!-- The server compares the typed email with the account's. -->
			<Button type="submit" data-variant="danger" data-testid="admin-delete">
				{m.admin_delete_submit()}
			</Button>
		</div>
	</form>
</Card>
