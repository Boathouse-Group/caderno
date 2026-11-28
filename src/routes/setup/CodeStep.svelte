<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import { m } from '#lib/paraglide/messages.js';
	import { setupCodeSchema } from '#lib/schemas/instance.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import { Field, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';

	interface Props {
		data: SuperValidated<Infer<typeof setupCodeSchema>>;
		/** The link from the log carried a code that is not (or no longer) valid. */
		linkRejected: boolean;
		/** Arrived from the old address after the public address changed. */
		moved: boolean;
	}

	let { data, linkRejected, moved }: Props = $props();

	const { form, errors, enhance, submitting } = superForm(
		untrack(() => data),
		{ validators: zod4Client(setupCodeSchema), resetForm: false }
	);
</script>

<Card padding="lg" class="flex flex-col gap-6">
	<h2 class="flex items-center gap-3 text-3xl">
		<KeyRound aria-hidden="true" class="size-7 text-navy" />
		{m.setup_code_title()}
	</h2>
	<p class="text-xl text-ink-soft">{m.setup_code_intro()}</p>
	<div class="flex flex-col gap-2">
		<p class="text-lg">{m.setup_code_where()}</p>
		<pre
			class="rounded-control border border-line bg-wash px-4 py-3 font-mono text-lg wrap-anywhere whitespace-pre-wrap"><code
				>docker compose logs app | grep "SETUP REQUIRED"</code
			></pre>
		<p class="text-ink-muted">{m.setup_code_where_other()}</p>
	</div>
	{#if moved}
		<Alert kind="info" data-testid="code-moved">{m.setup_code_moved()}</Alert>
	{/if}
	{#if linkRejected}
		<Alert kind="error">{m.setup_code_link_rejected()}</Alert>
	{/if}
	<form method="POST" action="?/code" use:enhance class="flex flex-col gap-6" novalidate>
		<Field invalid={!!$errors.code}>
			<FieldLabel>{m.setup_code_label()}</FieldLabel>
			<Input
				name="code"
				autocomplete="off"
				spellcheck={false}
				placeholder="0000-0000-0000-0000"
				class="font-mono"
				bind:value={$form.code}
			/>
			{#if $errors.code}
				<FieldError match>
					{$errors.code.includes('wrong_code') ? m.setup_code_wrong() : m.setup_code_missing()}
				</FieldError>
			{/if}
		</Field>
		<Button data-variant="primary" type="submit" disabled={$submitting} class="self-start">
			{#if $submitting}<Spinner size="sm" decorative />{/if}
			{m.setup_code_submit()}
		</Button>
	</form>
</Card>
