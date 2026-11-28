<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance as kitEnhance } from '$app/forms';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { m } from '#lib/paraglide/messages.js';
	import { setupAdminSchema, type InstanceSettingsInput } from '#lib/schemas/instance.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import { Field, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';

	interface Props {
		data: {
			form: SuperValidated<Infer<typeof setupAdminSchema>>;
			/** The public address just saved. */
			origin: string;
			/** Whether the browser is already at the public address. */
			atOrigin: boolean;
			summary: InstanceSettingsInput;
		};
	}

	let { data }: Props = $props();

	const { form, errors, enhance, submitting } = superForm(
		untrack(() => data.form),
		{
			validators: zod4Client(setupAdminSchema),
			resetForm: false,
			// The sign-in link is a Better Auth route, outside the router: open it as a page.
			onResult: ({ result, cancel }) => {
				if (result.type !== 'redirect') return;
				cancel();
				window.location.assign(result.location);
			}
		}
	);

	const summary = $derived(data.summary);
</script>

<Card tone="selection" shadow="none" class="flex flex-col gap-3">
	<h2 class="text-2xl">{m.setup_summary_title()}</h2>
	<dl class="grid gap-x-6 gap-y-2 text-lg sm:grid-cols-[auto_1fr]">
		<dt class="font-semibold">{m.instance_name_label()}</dt>
		<dd>{summary.appName}</dd>
		<dt class="font-semibold">{m.instance_origin_label()}</dt>
		<dd class="break-all">{summary.origin}</dd>
		<dt class="font-semibold">{m.instance_section_signups()}</dt>
		<dd>{summary.signups === 'open' ? m.instance_signups_open() : m.instance_signups_invite()}</dd>
		<dt class="font-semibold">{m.instance_section_mail()}</dt>
		<dd>
			{summary.mail === 'smtp'
				? m.setup_summary_smtp({ host: summary.smtpHost })
				: m.instance_mail_log()}
		</dd>
	</dl>
	<form method="POST" action="?/editSettings" use:kitEnhance>
		<Button type="submit" data-variant="ghost" class="-ml-4.5">{m.setup_summary_edit()}</Button>
	</form>
</Card>

{#if summary.mail === 'log'}
	<Alert kind="error" title={m.instance_mail_log_warning_title()}>
		{m.instance_mail_log_warning_body()}
	</Alert>
{/if}

{#if !data.atOrigin}
	<Card padding="lg" class="flex flex-col items-start gap-5">
		<h2 class="text-3xl">{m.setup_other_address_title()}</h2>
		<p class="text-xl">{m.setup_other_address_body({ origin: data.origin })}</p>
		<!-- eslint-disable svelte/no-navigation-without-resolve -- the public address may be another host -->
		<a
			href={`${data.origin}/setup`}
			class="text-xl font-semibold underline underline-offset-4"
			data-sveltekit-reload
		>
			{m.setup_other_address_link({ origin: data.origin })}
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</Card>
{:else}
	<Card padding="lg" class="flex flex-col gap-6">
		<div class="flex flex-col gap-3">
			<h2 class="text-3xl">{m.setup_account_title()}</h2>
			<p class="text-xl text-ink-soft">{m.setup_account_intro()}</p>
		</div>
		<form method="POST" action="?/account" use:enhance class="flex flex-col gap-6" novalidate>
			<Field invalid={!!$errors.name}>
				<FieldLabel>{m.setup_account_name()}</FieldLabel>
				<Input name="name" autocomplete="name" required bind:value={$form.name} />
				{#if $errors.name}<FieldError match>{m.setup_account_name_invalid()}</FieldError>{/if}
			</Field>
			<Field invalid={!!$errors.email}>
				<FieldLabel>{m.setup_account_email()}</FieldLabel>
				<Input
					name="email"
					type="email"
					autocomplete="email"
					inputmode="email"
					required
					bind:value={$form.email}
				/>
				{#if $errors.email}<FieldError match>{m.login_email_invalid()}</FieldError>{/if}
			</Field>
			<Button data-variant="primary" type="submit" disabled={$submitting} class="self-start">
				{#if $submitting}<Spinner size="sm" decorative />{/if}
				{m.setup_account_submit()}
			</Button>
		</form>
	</Card>
{/if}
