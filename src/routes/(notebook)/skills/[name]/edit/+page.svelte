<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
	import type { Infer } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { invalidateAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { MAX_NOTE_KB } from '#lib/notes/limits.ts';
	import { baseSkillEditSchema, type BaseSkillSaveMessage } from '#lib/schemas/settings.ts';
	import NoteEditor from '#lib/components/notes/NoteEditor.svelte';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// A refused save keeps the person's text: the form is never reset.
	const { form, enhance, submitting, message } = superForm<
		Infer<typeof baseSkillEditSchema>,
		BaseSkillSaveMessage
	>(
		untrack(() => data.form),
		{ validators: zod4Client(baseSkillEditSchema), resetForm: false }
	);
</script>

<svelte:head>
	<title>{data.name} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<form method="POST" action="?/save" use:enhance class="flex flex-col gap-6">
	<div class="flex flex-col gap-4">
		<h1 class="max-w-full font-note-title text-4xl wrap-anywhere sm:text-5xl">{data.name}</h1>
		<p class="font-note text-lg text-ink-muted">{data.description}</p>
	</div>
	<input type="hidden" name="content" value={$form.content} />

	{#if $message?.kind === 'limit'}
		<Alert kind="error">{m.limit_notes({ max: $message.max })}</Alert>
	{:else if $message?.kind === 'storage_full'}
		<Alert kind="error" data-testid="storage-full-alert">{m.storage_full()}</Alert>
	{:else if $message?.kind === 'too_large'}
		<Alert kind="error">{m.notes_too_large({ kb: MAX_NOTE_KB })}</Alert>
	{:else if $message?.kind === 'busy'}
		<Alert kind="error">{m.notes_action_busy()}</Alert>
	{:else if $message?.kind === 'conflict'}
		<Alert kind="error" title={m.notes_conflict_title()}>
			{m.notes_conflict_body()}
			{#snippet actions()}
				<Button
					data-variant="secondary"
					onclick={() => invalidateAll()}
					pendingAnnouncement={m.common_loading()}
				>
					{m.common_reload()}
				</Button>
			{/snippet}
		</Alert>
	{/if}

	<NoteEditor label={m.notes_editor_label()} bind:value={$form.content} />

	<div class="flex flex-wrap gap-4">
		<Button data-variant="primary" type="submit" disabled={$submitting}>
			{#if $submitting}<Spinner
					size="sm"
					decorative
				/>{m.common_saving()}{:else}{m.common_save()}{/if}
		</Button>
		<Button data-variant="secondary">
			{#snippet render({ props })}
				<a
					{...props}
					type={undefined}
					href={resolve('/(notebook)/skills/[name]', { name: data.name })}
				>
					{m.common_cancel()}
				</a>
			{/snippet}
		</Button>
	</div>
</form>
