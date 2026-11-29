<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance as enhanceAction } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { passkeyNameSchema } from '#lib/schemas/settings.ts';
	import { RECENT_SIGN_IN_REQUIRED } from '#lib/recent-sign-in.ts';
	import RecentSignInDialog from '#lib/components/recent-sign-in/RecentSignInDialog.svelte';
	import { RecentSignIn } from '#lib/components/recent-sign-in/recent-sign-in.svelte.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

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
</div>

<RecentSignInDialog {recent} email={data.signIn.email} hasPasskey={data.signIn.hasPasskey} />
