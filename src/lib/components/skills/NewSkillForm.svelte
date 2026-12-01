<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { m } from '#lib/paraglide/messages.js';
	import { folderSkillSchema } from '#lib/schemas/settings.ts';
	import Card from '#lib/components/ui/Card.svelte';
	import Spinner from '#lib/components/ui/Spinner.svelte';

	interface Props {
		/** The form of the page's load, posted to the skills folder's `createSkill` action. */
		data: SuperValidated<Infer<typeof folderSkillSchema>>;
	}

	let { data }: Props = $props();

	// A refused name keeps what was typed.
	const { form, errors, enhance, submitting } = superForm(
		untrack(() => data),
		{ validators: zod4Client(folderSkillSchema), resetForm: false }
	);
</script>

<Card padding="lg" class="flex flex-col gap-8" data-testid="new-skill">
	<h2 class="flex items-center gap-3 text-2xl">
		<Sparkles aria-hidden="true" class="size-6 text-navy" />
		{m.skills_new_title()}
	</h2>
	<form method="POST" action="?/createSkill" use:enhance class="flex flex-col gap-8">
		<Field invalid={!!$errors.title}>
			<FieldLabel>{m.skills_new_name()}</FieldLabel>
			<FieldDescription>{m.skills_new_name_hint()}</FieldDescription>
			<Input name="title" maxlength={80} required class="max-w-field" bind:value={$form.title} />
			{#if $errors.title?.includes('storage_full')}
				<FieldError match>{m.storage_full()}</FieldError>
			{:else if $errors.title?.includes('busy')}
				<FieldError match>{m.notes_action_busy()}</FieldError>
			{:else if $errors.title?.includes('dot_name')}
				<FieldError match>{m.notes_action_name_dot()}</FieldError>
			{:else if $errors.title?.includes('invisible')}
				<FieldError match>{m.notes_action_name_invisible()}</FieldError>
			{:else if $errors.title}
				<FieldError match>{m.skills_new_name_invalid()}</FieldError>
			{/if}
		</Field>
		<Field>
			<FieldLabel>{m.skills_new_description()}</FieldLabel>
			<FieldDescription>{m.skills_new_description_hint()}</FieldDescription>
			<Input
				name="description"
				maxlength={300}
				required
				class="max-w-field-long"
				bind:value={$form.description}
			/>
		</Field>
		<div>
			<Button data-variant="primary" type="submit" disabled={$submitting}>
				{#if $submitting}<Spinner size="sm" decorative />{/if}
				{m.skills_new_create()}
			</Button>
		</div>
	</form>
</Card>
