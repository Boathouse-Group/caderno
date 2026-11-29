<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import RecentSignInDialog from '#lib/components/recent-sign-in/RecentSignInDialog.svelte';
	import RecentSignInSteps from '#lib/components/recent-sign-in/RecentSignInSteps.svelte';
	import { RecentSignIn } from '#lib/components/recent-sign-in/recent-sign-in.svelte.ts';
	import type { RecentAnswer } from '#lib/server/admin/recent-sign-in.ts';
	import { actionOn } from '#lib/action-url.ts';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { enhance as kitEnhance } from '$app/forms';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { connectSchema } from '#lib/schemas/auth.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import Checkbox from '#lib/components/ui/Checkbox.svelte';
	import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import ScopeFields from '#lib/components/ScopeFields.svelte';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import type { PageProps } from './$types';
	import type { ConnectMessage } from './+page.server';

	let { data, form: actionForm }: PageProps = $props();

	// "Allow" waits for this window when the sign-in is not recent.
	const recent = new RecentSignIn(
		untrack(() => data.signIn.freshUntil),
		untrack(() => data.signIn.freshMinutes)
	);
	const recentAnswer = $derived(
		actionForm && 'recent' in actionForm ? (actionForm.recent as RecentAnswer) : null
	);
	let hydrated = $state(false);
	onMount(() => (hydrated = true));
	let allowForm = $state<HTMLFormElement>();

	/**
	 * The window opens before the post when the page knows the sign-in is old, and after it when
	 * the server finds it old; the same form then posts again with what was chosen.
	 */
	const { form, errors, enhance, submitting, message } = superForm<
		typeof data.form.data,
		ConnectMessage
	>(
		untrack(() => data.form),
		{
			validators: zod4Client(connectSchema),
			resetForm: false,
			onSubmit: async ({ cancel }) => {
				if (!(await recent.ensure())) cancel();
			},
			onUpdated: async ({ form: answered }) => {
				if (answered.message?.kind !== 'reauth') return;
				recent.expire();
				if (await recent.confirm()) allowForm?.requestSubmit();
			}
		}
	);

	const client = $derived(data.client);
	const folders = $derived(data.folders);
	// Named actions go in the query string. Keep the signed OAuth request that is already there
	// (without the name of an action posted before, such as the recent sign-in's steps).
	const allowAction = $derived(actionOn(page.url, 'allow'));
	const denyAction = $derived(actionOn(page.url, 'deny'));
	// An active connection of the same app with the name typed now: offer to replace it.
	const previous = $derived(
		data.sameApp.find((c) => c.name.trim().toLowerCase() === $form.name.trim().toLowerCase())
	);
	const hasErrors = $derived(Object.values($errors).some(Boolean));
</script>

{#snippet carry()}
	<!-- Each code step posts the choices along, so the form shows them again once confirmed. -->
	<input type="hidden" name="name" value={$form.name} />
	<input type="hidden" name="access" value={$form.access} />
	<input type="hidden" name="folders" value={$form.folders} />
	{#each $form.folderIds as id (id)}
		<input type="hidden" name="folderIds" value={id} />
	{/each}
	{#if $form.replace}<input type="hidden" name="replace" value="true" />{/if}
{/snippet}

<svelte:head>
	<title>{m.connect_page_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="px-4 py-12 sm:py-20">
	<div class="mx-auto flex w-full max-w-3xl flex-col gap-10">
		<header class="flex flex-col gap-3">
			<h1 class="text-4xl text-balance sm:text-5xl">
				{m.connect_title({ client: client.name })}
			</h1>
			<p class="text-xl text-ink-soft">{m.connect_intro()}</p>
			<p class="text-ink-soft" data-testid="connect-return-host">
				{m.connect_return_host({ host: data.returnHost })}
			</p>
		</header>

		{#if !hydrated && ($message?.kind === 'reauth' || recentAnswer)}
			<!-- Without scripts there is no window: the steps of the recent sign-in show here. -->
			<Card padding="lg" class="flex flex-col gap-5" data-testid="recent-sign-in-card">
				<h2 class="flex items-center gap-3 text-2xl">
					<ShieldCheck aria-hidden="true" class="size-6 text-navy" />
					{m.instance_reauth_title()}
				</h2>
				<p class="text-lg text-ink-soft">
					{m.connect_reauth_body({ minutes: data.signIn.freshMinutes })}
				</p>
				<RecentSignInSteps
					email={data.signIn.email}
					hasPasskey={false}
					answer={recentAnswer}
					confirmedText={m.connect_reauth_confirmed()}
					{carry}
				/>
			</Card>
		{/if}

		<!--
			The allow form uses `display: contents`, so its fields and the separate
			cancel form share one flex layout and the two buttons sit side by side.
		-->
		<Card
			padding="lg"
			class="flex flex-wrap items-center gap-x-4 gap-y-10 [&>form.contents>*]:w-full"
		>
			<form
				method="POST"
				action={allowAction}
				use:enhance
				bind:this={allowForm}
				class="contents"
				novalidate
			>
				<Field invalid={!!$errors.name}>
					<FieldLabel>{m.connect_name_label()}</FieldLabel>
					<FieldDescription>{m.connect_name_hint()}</FieldDescription>
					<Input name="name" maxlength={60} required autocomplete="off" bind:value={$form.name} />
					{#if $errors.name}<FieldError match>{m.connect_name_invalid()}</FieldError>{/if}
				</Field>

				<ScopeFields
					bind:access={$form.access}
					bind:folders={$form.folders}
					bind:folderIds={$form.folderIds}
					folderList={folders}
					folderError={Boolean($errors.folderIds)}
				/>

				{#if previous}
					<Checkbox
						name="replace"
						label={m.connect_replace({ name: previous.name })}
						description={m.connect_replace_hint()}
						bind:checked={$form.replace}
						class="rounded-control border border-line bg-wash p-4"
					/>
				{/if}

				{#if $message?.kind === 'limit'}
					<Alert kind="error" data-testid="limit-alert">
						{m.limit_assistants({ max: $message.max })}
					</Alert>
				{/if}
				{#if hasErrors}
					<Alert kind="error">{m.connect_error()}</Alert>
				{/if}

				<hr class="border-t border-line" />

				<div class="w-auto!">
					<Button data-variant="primary" type="submit" disabled={$submitting}>
						{#if $submitting}<Spinner size="sm" decorative />{/if}
						{m.connect_allow()}
					</Button>
				</div>
			</form>

			<form method="POST" action={denyAction} use:kitEnhance>
				<Button type="submit" data-variant="secondary">{m.common_cancel()}</Button>
			</form>
		</Card>

		<div aria-hidden="true" class="flex justify-center gap-3">
			<Badge tone="navy">{PUBLIC_APP_NAME}</Badge>
			<Badge tone="outline">{client.name}</Badge>
		</div>
	</div>
</div>

<RecentSignInDialog
	{recent}
	email={data.signIn.email}
	hasPasskey={data.signIn.hasPasskey}
	description={m.connect_reauth_body({ minutes: data.signIn.freshMinutes })}
/>
