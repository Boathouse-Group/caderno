<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Download from '@lucide/svelte/icons/download';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Trash2 from '@lucide/svelte/icons/trash-2';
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
	import { Field, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { m } from '#lib/paraglide/messages.js';
	import type { Question } from '#lib/confirm.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import RecentSignInDialog from '#lib/components/recent-sign-in/RecentSignInDialog.svelte';
	import RecentSignInSteps from '#lib/components/recent-sign-in/RecentSignInSteps.svelte';
	import { guarded, RecentSignIn } from '#lib/components/recent-sign-in/recent-sign-in.svelte.ts';
	import { actionOn } from '#lib/action-url.ts';
	import type { OwnDeletionRefusal } from '#lib/server/account/deletion.ts';
	import type { DeletionOutcome, RecentAnswer } from './+page.server';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const ask = createConfirm<Question>();
	const recent = new RecentSignIn(
		untrack(() => data.freshUntil),
		untrack(() => data.freshMinutes)
	);
	let hydrated = $state(false);
	onMount(() => (hydrated = true));

	const outcome = $derived(form && !('recent' in form) ? (form as DeletionOutcome) : null);
	const recentAnswer = $derived(form && 'recent' in form ? (form.recent as RecentAnswer) : null);
	const confirmed = guarded(recent, ask, {
		title: untrack(() => m.delete_confirm_title({ email: data.email })),
		description: m.delete_confirm_body(),
		action: m.delete_confirm_action(),
		danger: true
	});
	/** The typed email is not the account's: the question does not open. The server checks it too. */
	let typedWrong = $state(false);
	const submitDeletion: SubmitFunction = (input) => {
		const field = input.formData.get('email');
		const typed = (typeof field === 'string' ? field : '').trim().toLowerCase();
		typedWrong = typed !== data.email.trim().toLowerCase();
		return typedWrong ? input.cancel() : confirmed(input);
	};
	/** What stops the deletion: what the page found, or what the last post refused. */
	const refusals = $derived(outcome?.refused ?? data.preview.refusals);

	/** Each refusal, with what to do and where. */
	function refusalOf(code: OwnDeletionRefusal): {
		text: string;
		link?: { route: '/settings/team' | '/settings/admin'; label: string };
	} {
		switch (code) {
			case 'last_admin':
				return {
					text: m.delete_refusal_last_admin(),
					link: {
						route: '/settings/team',
						label: m.delete_refusal_open({ tab: m.settings_tab_team() })
					}
				};
			case 'instance_admin':
				return {
					text: m.delete_refusal_instance_admin(),
					link: {
						route: '/settings/admin',
						label: m.delete_refusal_open({ tab: m.settings_tab_admin() })
					}
				};
			default:
				return { text: m.delete_refusal_other({ app: PUBLIC_APP_NAME }) };
		}
	}
</script>

<svelte:head>
	<title>{m.delete_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-10">
	<!-- Without scripts there is no window: the steps of the recent sign-in show here. -->
	{#if !hydrated && (outcome?.reauth || recentAnswer)}
		<Card padding="lg" class="flex flex-col gap-5" data-testid="recent-sign-in-card">
			<h2 class="flex items-center gap-3 text-2xl">
				<ShieldCheck aria-hidden="true" class="size-6 text-navy" />
				{m.instance_reauth_title()}
			</h2>
			<p class="text-lg text-ink-soft">{m.delete_reauth_body({ minutes: data.freshMinutes })}</p>
			<RecentSignInSteps
				email={data.email}
				hasPasskey={false}
				answer={recentAnswer}
				confirmedText={m.delete_reauth_confirmed()}
			/>
		</Card>
	{/if}

	<Card padding="lg" class="flex flex-col gap-5">
		<h2 class="flex items-center gap-3 text-3xl">
			<Trash2 aria-hidden="true" class="size-7 text-danger" />
			{m.delete_title()}
		</h2>
		<p class="text-lg">{m.delete_intro()}</p>
		<p class="text-lg text-ink-soft">{m.delete_export_body()}</p>
		<form method="POST" action={resolve('/export/notebook.zip')}>
			<Button data-variant="secondary" type="submit" data-testid="delete-export">
				<Download aria-hidden="true" class="size-5" />
				{m.data_export_action()}
			</Button>
		</form>
	</Card>

	<Card padding="lg" class="flex flex-col gap-6" data-testid="delete-what">
		<div class="flex flex-col gap-3">
			<h2 class="text-2xl">{m.delete_goes_title()}</h2>
			<p class="text-lg text-ink-soft">{m.delete_goes_body()}</p>
			{#if data.preview.sharedFolders > 0}
				<p class="text-lg font-semibold" data-testid="delete-shared">
					{data.preview.sharedFolders === 1
						? m.delete_goes_shared_one()
						: m.delete_goes_shared_many({ count: data.preview.sharedFolders })}
				</p>
			{/if}
			<dl class="grid grid-cols-2 gap-4 sm:max-w-xl sm:grid-cols-3" data-testid="delete-counts">
				<div class="flex flex-col gap-1">
					<dt class="text-ink-soft">{m.admin_account_notes()}</dt>
					<dd class="text-xl font-semibold">{data.preview.notes}</dd>
				</div>
				<div class="flex flex-col gap-1">
					<dt class="text-ink-soft">{m.settings_folders_folders_title()}</dt>
					<dd class="text-xl font-semibold">{data.preview.folders}</dd>
				</div>
				<div class="flex flex-col gap-1">
					<dt class="text-ink-soft">{m.admin_account_connections()}</dt>
					<dd class="text-xl font-semibold">{data.preview.connections}</dd>
				</div>
			</dl>
		</div>
		<div class="flex flex-col gap-3">
			<h2 class="text-2xl">{m.delete_stays_title()}</h2>
			<ul
				class="flex list-disc flex-col gap-2 pl-6 text-lg text-ink-soft"
				data-testid="delete-stays"
			>
				<li>{m.delete_stays_versions()}</li>
				{#if data.stays.teams}<li>{m.delete_stays_team()}</li>{/if}
				{#if data.stays.analytics}<li>{m.delete_stays_analytics()}</li>{/if}
				{#if data.stays.hosted}
					<li>{m.delete_stays_email_logs()}</li>
					<li>{m.delete_stays_server_logs()}</li>
					<li>{m.delete_stays_backups()}</li>
					<li>{m.delete_stays_deleted_id()}</li>
				{/if}
			</ul>
		</div>
	</Card>

	<!-- While something stops the deletion, the page says what to do instead of the form. -->
	{#if refusals.length > 0}
		<Alert kind="error" title={m.delete_refused_title()} data-testid="delete-refused">
			<ul class="flex flex-col gap-3">
				{#each refusals as code (code)}
					{@const refusal = refusalOf(code)}
					<li class="flex flex-col gap-1" data-refusal={code}>
						<span>{refusal.text}</span>
						{#if refusal.link}
							<a
								href={resolve(refusal.link.route)}
								class="inline-flex min-h-11 items-center self-start font-semibold text-navy underline"
							>
								{refusal.link.label}
							</a>
						{/if}
					</li>
				{/each}
			</ul>
		</Alert>
	{:else}
		<Card padding="lg" class="flex flex-col gap-5" data-testid="delete-card">
			{#if outcome?.confirm}
				<!-- Without scripts, the second question is this step of the page. -->
				<h2 class="text-2xl wrap-anywhere">
					{m.delete_confirm_title({ email: outcome.confirm.email })}
				</h2>
				<p class="text-lg text-ink-soft">{m.delete_confirm_body()}</p>
				<form
					method="POST"
					action={actionOn(page.url, 'deleteAccount')}
					class="flex flex-wrap gap-3"
				>
					<input type="hidden" name="email" value={outcome.confirm.email} />
					<input type="hidden" name="confirmed" value="yes" />
					<Button type="submit" data-variant="danger" data-testid="delete-confirm">
						{m.delete_confirm_action()}
					</Button>
					<Button data-variant="secondary">
						{#snippet render({ props })}
							<a {...props} type={undefined} href={resolve('/settings/data')}>
								{m.common_cancel()}
							</a>
						{/snippet}
					</Button>
				</form>
			{:else}
				<!-- Deleting asks twice: the account's email typed here, then the confirmation. -->
				<form
					method="POST"
					action={actionOn(page.url, 'deleteAccount')}
					class="flex flex-col gap-5"
					use:enhance={submitDeletion}
				>
					<h2 class="text-2xl">{m.delete_form_title()}</h2>
					<p class="text-ink-soft">{m.delete_reauth_line({ minutes: data.freshMinutes })}</p>
					{#if typedWrong || outcome?.error === 'email_mismatch'}
						<Alert kind="error" data-testid="delete-error">{m.delete_email_mismatch()}</Alert>
					{/if}
					<Field>
						<FieldLabel>{m.delete_email_label()}</FieldLabel>
						<Input
							type="email"
							name="email"
							required
							autocomplete="off"
							class="max-w-field"
							data-testid="delete-email"
						/>
					</Field>
					<!-- With scripts the window asks the second question before the post. -->
					<input type="hidden" name="confirmed" value={hydrated ? 'yes' : ''} />
					<div>
						<Button type="submit" data-variant="danger" data-testid="delete-submit">
							{m.delete_submit()}
						</Button>
					</div>
				</form>
			{/if}
		</Card>
	{/if}
</div>

<RecentSignInDialog
	{recent}
	email={data.email}
	hasPasskey={data.hasPasskey}
	description={m.delete_reauth_body({ minutes: data.freshMinutes })}
/>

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
