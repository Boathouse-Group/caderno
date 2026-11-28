<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { m } from '#lib/paraglide/messages.js';
	import { teamTrialSchema } from '#lib/schemas/settings.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import { teamErrorText } from './texts';
	import type { RenameMessage } from './+page.server';

	/** A form with the team's name: creates a team where there are no plans, or renames the team. */
	interface Props {
		data: SuperValidated<Infer<typeof teamTrialSchema>, RenameMessage>;
		kind: 'create' | 'rename';
		/** The form action, `?/create` or `?/rename` unless given. */
		action?: string;
		submitLabel: string;
	}

	let { data, kind, action = `?/${kind}`, submitLabel }: Props = $props();

	const { form, errors, enhance, submitting, message } = superForm<
		Infer<typeof teamTrialSchema>,
		RenameMessage
	>(
		untrack(() => data),
		{ validators: zod4Client(teamTrialSchema), invalidateAll: true, resetForm: false }
	);
</script>

<form method="POST" {action} use:enhance class="flex flex-col gap-6">
	{#if $message?.kind === 'renamed'}
		<Alert kind="success" data-testid="team-renamed">{m.team_done_renamed()}</Alert>
	{/if}
	<Field invalid={!!$errors.teamName}>
		<FieldLabel>{m.team_name_label()}</FieldLabel>
		<Input
			name="teamName"
			required
			maxlength={60}
			class="max-w-field"
			bind:value={$form.teamName}
		/>
		{#if $errors.teamName}
			<FieldError match>
				{teamErrorText($errors.teamName[0]) ?? m.team_name_invalid()}
			</FieldError>
		{/if}
	</Field>
	<div>
		<Button
			data-variant="primary"
			type="submit"
			disabled={$submitting}
			data-testid="team-{kind}-submit"
		>
			{#if $submitting}<Spinner size="sm" decorative />{/if}
			{submitLabel}
		</Button>
	</div>
</form>
