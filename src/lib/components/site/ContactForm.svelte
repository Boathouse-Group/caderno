<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import MailCheck from '@lucide/svelte/icons/mail-check';
	import { m } from '#lib/paraglide/messages.js';
	import { contactSchema } from '#lib/schemas/contact.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { Textarea } from '@ui-sdk/svelte/textarea';

	type ContactMessage = { kind: 'sent'; email: string } | { kind: 'error' } | { kind: 'limited' };

	interface Props {
		data: SuperValidated<Infer<typeof contactSchema>, ContactMessage>;
	}

	let { data }: Props = $props();

	const { form, errors, enhance, submitting, message } = superForm(
		untrack(() => data),
		{ validators: zod4Client(contactSchema) }
	);
</script>

{#if $message?.kind === 'sent'}
	<div class="flex flex-col items-start gap-4" role="status" data-testid="contact-sent">
		<span
			aria-hidden="true"
			class="grid size-14 place-items-center rounded-card bg-selection text-navy"
		>
			<MailCheck class="size-7" />
		</span>
		<h3 class="text-3xl">{m.contact_sent_title()}</h3>
		<p class="text-xl">{m.contact_sent_body({ email: $message.email })}</p>
	</div>
{:else}
	<form method="POST" use:enhance class="flex flex-col gap-6" novalidate>
		{#if $message?.kind === 'error'}
			<Alert kind="error" title={m.contact_error_title()}>{m.contact_error_body()}</Alert>
		{:else if $message?.kind === 'limited'}
			<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
		{/if}
		<div class="grid gap-6 sm:grid-cols-2">
			<Field invalid={!!$errors.name}>
				<FieldLabel>{m.contact_name()}</FieldLabel>
				<Input name="name" autocomplete="name" required bind:value={$form.name} />
				{#if $errors.name}<FieldError match>{m.contact_name_invalid()}</FieldError>{/if}
			</Field>
			<Field invalid={!!$errors.email}>
				<FieldLabel>{m.contact_email()}</FieldLabel>
				<Input
					name="email"
					type="email"
					autocomplete="email"
					inputmode="email"
					required
					bind:value={$form.email}
				/>
				{#if $errors.email}<FieldError match>{m.contact_email_invalid()}</FieldError>{/if}
			</Field>
		</div>
		<Field invalid={!!$errors.company}>
			<FieldLabel>{m.contact_company()}</FieldLabel>
			<Input name="company" autocomplete="organization" required bind:value={$form.company} />
			{#if $errors.company}<FieldError match>{m.contact_company_invalid()}</FieldError>{/if}
		</Field>
		<Field invalid={!!$errors.message}>
			<FieldLabel>{m.contact_message()}</FieldLabel>
			<FieldDescription>{m.contact_message_hint()}</FieldDescription>
			<Textarea name="message" rows={5} required bind:value={$form.message} />
			{#if $errors.message}<FieldError match>{m.contact_message_invalid()}</FieldError>{/if}
		</Field>
		<!-- Hidden from people; only bots fill it. -->
		<div class="absolute -left-[9999px]" aria-hidden="true">
			<label>
				{m.contact_website()}
				<input name="website" tabindex="-1" autocomplete="off" bind:value={$form.website} />
			</label>
		</div>
		<Button data-variant="primary" type="submit" disabled={$submitting} class="self-start">
			{#if $submitting}
				<Spinner size="sm" decorative />
				{m.contact_sending()}
			{:else}
				{m.contact_submit()}
			{/if}
		</Button>
	</form>
{/if}
