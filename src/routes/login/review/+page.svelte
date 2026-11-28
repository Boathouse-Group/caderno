<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import type { Infer } from 'sveltekit-superforms';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { reviewLoginSchema } from '#lib/schemas/auth.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import { Field, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const { form, errors, enhance, submitting, message } = superForm<
		Infer<typeof reviewLoginSchema>,
		'invalid' | 'limited'
	>(
		untrack(() => data.form),
		{ validators: zod4Client(reviewLoginSchema), resetForm: false }
	);
</script>

<svelte:head>
	<title>{m.login_review_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-1 items-start justify-center px-4 py-14 sm:py-24">
	<Card class="w-full max-w-xl" padding="lg">
		<div class="flex flex-col gap-6">
			<div class="flex flex-col gap-3">
				<h1 class="text-4xl sm:text-5xl">{m.login_review_title()}</h1>
				<p class="text-lg text-ink-soft">{m.login_review_intro()}</p>
			</div>
			{#if $message === 'invalid'}
				<Alert kind="error" data-testid="review-login-error">{m.login_review_error()}</Alert>
			{:else if $message === 'limited'}
				<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
			{/if}
			<form method="POST" use:enhance class="flex flex-col gap-6" novalidate>
				<Field invalid={!!$errors.email}>
					<FieldLabel>{m.login_email_label()}</FieldLabel>
					<Input
						name="email"
						type="email"
						autocomplete="username"
						required
						bind:value={$form.email}
					/>
					{#if $errors.email}<FieldError match>{m.login_email_invalid()}</FieldError>{/if}
				</Field>
				<Field>
					<FieldLabel>{m.login_review_password()}</FieldLabel>
					<Input
						name="password"
						type="password"
						autocomplete="current-password"
						required
						bind:value={$form.password}
					/>
				</Field>
				<Button data-variant="primary" type="submit" disabled={$submitting} class="self-start">
					{m.login_review_submit()}
				</Button>
			</form>
		</div>
	</Card>
</div>
