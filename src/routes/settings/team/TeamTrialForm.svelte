<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { m } from '#lib/paraglide/messages.js';
	import { teamTrialSchema } from '#lib/schemas/settings.ts';
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import { teamErrorText } from './texts';

	/** Starts the team trial: only the team's name is needed. */
	interface Props {
		data: SuperValidated<Infer<typeof teamTrialSchema>>;
		/** The form action. */
		action: string;
	}

	let { data, action }: Props = $props();

	const { form, errors, enhance, submitting } = superForm(
		untrack(() => data),
		{ validators: zod4Client(teamTrialSchema), invalidateAll: true }
	);
</script>

<form method="POST" {action} use:enhance class="flex flex-col gap-6">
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
			data-testid="team-trial-submit"
		>
			{#if $submitting}<Spinner size="sm" decorative />{/if}
			{m.team_trial_submit()}
		</Button>
	</div>
</form>
