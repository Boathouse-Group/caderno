<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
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

	let { data }: PageProps = $props();

	const { form, errors, enhance, submitting, message } = superForm<
		typeof data.form.data,
		{ kind: 'limit'; limit: string; max: number }
	>(
		untrack(() => data.form),
		{ validators: zod4Client(connectSchema), resetForm: false }
	);

	const client = $derived(data.client);
	const folders = $derived(data.folders);
	// Named actions go in the query string. Keep the signed OAuth request that is already there.
	const allowAction = $derived(`${page.url.search}&/allow`);
	const denyAction = $derived(`${page.url.search}&/deny`);
	// An active connection of the same app with the name typed now: offer to replace it.
	const previous = $derived(
		data.sameApp.find((c) => c.name.trim().toLowerCase() === $form.name.trim().toLowerCase())
	);
	const hasErrors = $derived(Object.values($errors).some(Boolean));
</script>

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

		<!--
			The allow form uses `display: contents`, so its fields and the separate
			cancel form share one flex layout and the two buttons sit side by side.
		-->
		<Card
			padding="lg"
			class="flex flex-wrap items-center gap-x-4 gap-y-10 [&>form.contents>*]:w-full"
		>
			<form method="POST" action={allowAction} use:enhance class="contents" novalidate>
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
