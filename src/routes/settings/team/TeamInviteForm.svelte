<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { m } from '#lib/paraglide/messages.js';
	import { teamInviteSchema } from '#lib/schemas/settings.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import type { InviteMessage } from './+page.server';
	import { teamErrorText } from './texts';

	/** Admins only: invites an email to the team. Each invitation takes a seat. */
	interface Props {
		data: SuperValidated<Infer<typeof teamInviteSchema>, InviteMessage>;
	}

	let { data }: Props = $props();

	const { form, errors, enhance, submitting, message } = superForm(
		untrack(() => data),
		{ validators: zod4Client(teamInviteSchema), resetForm: true, invalidateAll: true }
	);
</script>

<form method="POST" action="?/invite" use:enhance class="flex flex-col gap-6">
	{#if $message?.kind === 'invited'}
		<Alert kind="success">{m.team_invite_done({ email: $message.email })}</Alert>
	{:else if $message?.kind === 'limited'}
		<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
	{/if}
	<Field invalid={!!$errors.email}>
		<FieldLabel>{m.team_invite_email()}</FieldLabel>
		<FieldDescription>{m.team_invite_hint()}</FieldDescription>
		<Input
			type="email"
			name="email"
			required
			autocomplete="off"
			class="max-w-field"
			bind:value={$form.email}
		/>
		{#if $errors.email}
			<FieldError match>{teamErrorText($errors.email[0]) ?? m.login_email_invalid()}</FieldError>
		{/if}
	</Field>
	<div>
		<Button
			data-variant="primary"
			type="submit"
			disabled={$submitting}
			data-testid="team-invite-submit"
		>
			{#if $submitting}<Spinner size="sm" decorative />{/if}
			{m.team_invite_submit()}
		</Button>
	</div>
</form>
