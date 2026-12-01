<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { m } from '#lib/paraglide/messages.js';
	import { newSkillSchema } from '#lib/schemas/settings.ts';
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';

	/** Admins only: a new skill in the team space, opened for editing once created. */
	interface Props {
		data: SuperValidated<Infer<typeof newSkillSchema>>;
	}

	let { data }: Props = $props();

	const { form, errors, enhance, submitting } = superForm(
		untrack(() => data),
		{ validators: zod4Client(newSkillSchema) }
	);
</script>

<form method="POST" action="?/skill" use:enhance class="flex flex-col gap-6">
	<h3 class="text-xl">{m.team_skill_new()}</h3>
	<Field invalid={!!$errors.title}>
		<FieldLabel>{m.skills_new_name()}</FieldLabel>
		<FieldDescription>{m.skills_new_name_hint()}</FieldDescription>
		<Input name="title" required maxlength={80} class="max-w-field" bind:value={$form.title} />
		{#if $errors.title?.includes('storage_full')}
			<FieldError match>{m.storage_full_shared()}</FieldError>
		{:else if $errors.title?.includes('busy')}
			<FieldError match>{m.notes_action_busy()}</FieldError>
		{:else if $errors.title}
			<FieldError match>{m.skills_new_name_invalid()}</FieldError>
		{/if}
	</Field>
	<Field>
		<FieldLabel>{m.skills_new_description()}</FieldLabel>
		<FieldDescription>{m.skills_new_description_hint()}</FieldDescription>
		<Input
			name="description"
			required
			maxlength={300}
			class="max-w-field-long"
			bind:value={$form.description}
		/>
	</Field>
	<div>
		<Button
			type="submit"
			data-variant="secondary"
			disabled={$submitting}
			data-testid="team-skill-submit"
		>
			{#if $submitting}<Spinner size="sm" decorative />{/if}
			{m.skills_new_create()}
		</Button>
	</div>
</form>
