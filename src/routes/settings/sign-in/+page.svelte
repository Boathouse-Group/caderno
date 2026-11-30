<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance as enhanceAction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import LogOut from '@lucide/svelte/icons/log-out';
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
	import { getLocale } from '#lib/paraglide/runtime.js';
	import type { Question } from '#lib/confirm.ts';
	import { passkeyNameSchema } from '#lib/schemas/settings.ts';
	import { RECENT_SIGN_IN_REQUIRED } from '#lib/recent-sign-in.ts';
	import type { RecentAnswer } from '#lib/server/admin/recent-sign-in.ts';
	import RecentSignInDialog from '#lib/components/recent-sign-in/RecentSignInDialog.svelte';
	import RecentSignInSteps from '#lib/components/recent-sign-in/RecentSignInSteps.svelte';
	import { guarded, RecentSignIn } from '#lib/components/recent-sign-in/recent-sign-in.svelte.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import type { PageProps } from './$types';

	let { data, form: answered }: PageProps = $props();

	const recent = new RecentSignIn(
		untrack(() => data.signIn.freshUntil),
		untrack(() => data.signIn.freshMinutes)
	);
	let addFailed = $state(false);
	let added = $state(false);

	/** The passkey is made in the browser (WebAuthn); the server only checks and stores it. */
	const { form, errors, enhance, submitting } = superForm(
		untrack(() => data.addForm),
		{
			SPA: true,
			validators: zod4Client(passkeyNameSchema),
			resetForm: true,
			onSubmit: () => {
				addFailed = false;
				added = false;
			},
			onUpdate: async ({ form: submitted }) => {
				if (!submitted.valid) return;
				const { authClient } = await import('#lib/auth-client.ts');
				// A new passkey needs a recent sign-in: the window first when the page knows it is
				// old, and again when the server finds it old after all.
				for (let attempt = 0; attempt < 2; attempt++) {
					if (!(await recent.ensure())) return;
					const result = await authClient.passkey
						.addPasskey({ name: submitted.data.name })
						.catch(() => null);
					if (
						result?.error &&
						'code' in result.error &&
						result.error.code === RECENT_SIGN_IN_REQUIRED
					) {
						recent.expire();
						continue;
					}
					if (!result || result.error) {
						addFailed = true;
						return;
					}
					added = true;
					await invalidateAll();
					return;
				}
				addFailed = true;
			}
		}
	);

	const dateFormat = $derived(new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }));

	const ask = createConfirm<Question>();

	/** How many other sessions the last post ended. */
	const sessionsEnded = $derived(
		answered && 'sessionsEnded' in answered && typeof answered.sessionsEnded === 'number'
			? answered.sessionsEnded
			: null
	);
	/** Without scripts there is no window: an old sign-in gets the steps in the card. */
	const recentAnswer = $derived(
		answered && 'recent' in answered ? (answered.recent as RecentAnswer) : null
	);
	const recentSteps = $derived(!!answered && ('reauth' in answered || 'recent' in answered));
</script>

<svelte:head>
	<title>{m.settings_tab_sign_in()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-8">
	<div class="flex flex-col gap-3">
		<h2 class="text-3xl">{m.settings_passkeys_title()}</h2>
		<p class="text-lg text-ink-soft">{m.settings_passkeys_intro()}</p>
	</div>

	<Card class="flex flex-col gap-5">
		<form method="POST" use:enhance class="flex flex-col gap-5" novalidate>
			<Field invalid={!!$errors.name}>
				<FieldLabel>{m.settings_passkey_name_label()}</FieldLabel>
				<FieldDescription>
					{m.settings_passkey_name_hint()}
					{m.settings_passkey_add_recent({ minutes: data.signIn.freshMinutes })}
				</FieldDescription>
				<Input name="name" maxlength={60} required class="max-w-field" bind:value={$form.name} />
				{#if $errors.name}
					<FieldError match>{m.settings_passkey_name_invalid()}</FieldError>
				{/if}
			</Field>
			<Button
				data-variant="primary"
				type="submit"
				disabled={$submitting}
				class="self-start"
				data-testid="passkey-add"
			>
				{#if $submitting}
					<Spinner size="sm" decorative />
				{:else}
					<KeyRound aria-hidden="true" class="size-5" />
				{/if}
				{m.settings_passkey_add()}
			</Button>
		</form>
		{#if addFailed}
			<Alert kind="error" data-testid="passkey-add-error">{m.settings_passkey_add_failed()}</Alert>
		{:else if added}
			<Alert kind="success">{m.settings_passkey_added()}</Alert>
		{/if}
	</Card>

	{#if data.passkeys.length === 0}
		<EmptyState title={m.settings_passkeys_empty()} description={m.settings_passkeys_empty_body()}>
			{#snippet icon()}<KeyRound aria-hidden="true" class="size-8" />{/snippet}
		</EmptyState>
	{:else}
		<Card padding="sm">
			<ul class="divide-y divide-line" data-testid="passkey-list">
				{#each data.passkeys as item (item.id)}
					<li
						class="flex flex-wrap items-center justify-between gap-3 px-3 py-4"
						data-testid="passkey-item"
					>
						<span class="flex min-w-0 flex-col">
							<span class="text-lg font-semibold break-words">
								{item.name || m.settings_passkey_unnamed()}
							</span>
							{#if item.createdAt}
								<span class="text-base text-ink-muted">
									{m.settings_passkey_created({ date: dateFormat.format(item.createdAt) })}
								</span>
							{/if}
						</span>
						<form method="POST" action="?/remove" use:enhanceAction>
							<input type="hidden" name="id" value={item.id} />
							<Button
								type="submit"
								data-variant="ghost"
								aria-label={m.settings_passkey_remove_named({
									name: item.name || m.settings_passkey_unnamed()
								})}
							>
								{m.settings_passkey_remove()}
							</Button>
						</form>
					</li>
				{/each}
			</ul>
		</Card>
	{/if}

	<section class="flex flex-col gap-6" aria-labelledby="sessions-title">
		<div class="flex flex-col gap-3">
			<h2 id="sessions-title" class="text-3xl">{m.settings_sessions_title()}</h2>
			<p class="text-lg text-ink-soft">{m.settings_sessions_body()}</p>
		</div>
		<Card class="flex flex-col gap-5" data-testid="sessions-card">
			<p class="text-lg text-ink-soft">
				{m.settings_sessions_recent({ minutes: data.signIn.freshMinutes })}
			</p>
			{#if recentSteps}
				<RecentSignInSteps email={data.signIn.email} hasPasskey={false} answer={recentAnswer} />
			{/if}
			<form
				method="POST"
				action="?/endOtherSessions"
				use:enhanceAction={guarded(recent, ask, {
					title: m.settings_sessions_confirm_title(),
					description: m.settings_sessions_confirm_body(),
					action: m.settings_sessions_end(),
					danger: true
				})}
			>
				<Button type="submit" data-variant="secondary" data-testid="sessions-end">
					<LogOut aria-hidden="true" class="size-5" />
					{m.settings_sessions_end()}
				</Button>
			</form>
			{#if sessionsEnded !== null}
				<Alert kind="success" data-testid="sessions-ended">
					{sessionsEnded > 0
						? m.settings_sessions_ended({ count: sessionsEnded })
						: m.settings_sessions_none()}
				</Alert>
			{/if}
		</Card>
	</section>
</div>

<RecentSignInDialog {recent} email={data.signIn.email} hasPasskey={data.signIn.hasPasskey} />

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
