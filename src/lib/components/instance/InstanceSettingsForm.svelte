<script lang="ts">
	import { untrack } from 'svelte';
	import { get } from 'svelte/store';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import Globe from '@lucide/svelte/icons/globe';
	import LogIn from '@lucide/svelte/icons/log-in';
	import Mail from '@lucide/svelte/icons/mail';
	import Tag from '@lucide/svelte/icons/tag';
	import Users from '@lucide/svelte/icons/users';
	import UsersRound from '@lucide/svelte/icons/users-round';
	import { m } from '#lib/paraglide/messages.js';
	import { providerRedirectUri } from '#lib/sign-in-provider.ts';
	import {
		instanceSettingsSchema,
		validPublicAddress,
		type SettingsMessage
	} from '#lib/schemas/instance.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import CopyField from '#lib/components/ui/CopyField.svelte';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import {
		Field,
		FieldControl,
		FieldDescription,
		FieldError,
		FieldLabel,
		FieldLegend,
		FieldSet
	} from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { Textarea } from '@ui-sdk/svelte/textarea';

	type Schema = Infer<typeof instanceSettingsSchema>;

	interface Props {
		data: {
			form: SuperValidated<Schema, SettingsMessage>;
			/** Form fields fixed by the server's environment. */
			pinned: string[];
			/** The address this app runs at. Another address in the form is checked first. */
			runningOrigin: string;
			canSave: boolean;
			hasSmtpPassword: boolean;
			hasProviderSecret: boolean;
		};
		submitLabel: string;
		/** Show who may sign up; the Admin tab has its own section for it. */
		signups?: boolean;
		/**
		 * The Admin tab's recent sign-in: asked for before a post when the sign-in is old, and
		 * again when the server still finds it old, after which the same post goes again.
		 */
		recent?: { ensure: () => Promise<boolean>; confirm: () => Promise<boolean> };
	}

	let { data, submitLabel, signups = true, recent }: Props = $props();

	/** The last post, to send it again after a new sign-in. */
	let lastPost: { form: HTMLFormElement; submitter: HTMLElement | null } | null = null;

	let slow = $state(false);
	/** The new address did not answer as this app. */
	let unreachable = $state(false);

	/** The boot id of the app that answers at `address`; throws when nothing answers. */
	async function bootIdAt(address: string): Promise<string> {
		const response = await fetch(`${address}/healthz`, {
			cache: 'no-store',
			signal: AbortSignal.timeout(8000)
		});
		const body = (await response.json()) as { boot?: unknown };
		if (typeof body.boot !== 'string') throw new Error('not this app');
		return body.boot;
	}

	/**
	 * After a save that changed settings the app restarts: wait for the new process, at the
	 * address it will have, then go on.
	 */
	async function waitForRestart(boot: string, next: string): Promise<void> {
		const started = Date.now();
		const healthz = `${new URL(next).origin}/healthz`;
		for (;;) {
			await new Promise((done) => setTimeout(done, 1000));
			if (Date.now() - started > 60_000) slow = true;
			try {
				const response = await fetch(healthz, { cache: 'no-store' });
				const body = response.ok ? ((await response.json()) as { boot?: string }) : null;
				if (body?.boot && body.boot !== boot) {
					window.location.assign(next);
					return;
				}
			} catch {
				// The app is between processes.
			}
		}
	}

	const { form, errors, enhance, submitting, message } = superForm<Schema, SettingsMessage>(
		untrack(() => data.form),
		{
			validators: zod4Client(instanceSettingsSchema),
			resetForm: false,
			// The running process still has the old settings: reloading the page data now would
			// show them, and in the wizard it would leave this step before the restart.
			invalidateAll: false,
			// A different public address is only saved with proof that it reaches this very
			// app: its /healthz must answer with the boot id the server will compare.
			onSubmit: async ({ action, formData, cancel, formElement, submitter }) => {
				unreachable = false;
				if (recent && !(await recent.ensure())) {
					cancel();
					return;
				}
				lastPost = {
					form: formElement,
					submitter: submitter instanceof HTMLElement ? submitter : null
				};
				if (!action.search.startsWith('?/settings')) return;
				const address = get(form).origin.trim();
				// An invalid address is left to the form's own validation.
				const target = validPublicAddress(address) ? URL.parse(address) : null;
				if (!target || target.origin === data.runningOrigin) return;
				try {
					formData.set('originProof', await bootIdAt(target.origin));
				} catch {
					unreachable = true;
					cancel();
				}
			},
			onUpdated: async ({ form: updated }) => {
				const result = updated.message;
				if (result?.kind === 'restarting') void waitForRestart(result.boot, result.next);
				if (result?.kind === 'sign-in-again' && recent && lastPost && (await recent.confirm())) {
					lastPost.form.requestSubmit(lastPost.submitter);
				}
			}
		}
	);

	const pinned = $derived(new Set(data.pinned));

	/** What the admin registers with the provider, at the address in the form. */
	const redirectUri = $derived(
		providerRedirectUri(
			validPublicAddress($form.origin.trim()) ? $form.origin.trim() : data.runningOrigin,
			$form.signInProvider === 'google' ? 'google' : 'oidc'
		)
	);

	const errorText: Record<string, () => string> = {
		appName: m.instance_name_invalid,
		origin: m.instance_origin_invalid,
		signupAllow: m.instance_allow_invalid,
		smtpHost: m.instance_smtp_host_invalid,
		smtpPort: m.instance_smtp_port_invalid,
		smtpPass: m.instance_smtp_pass_required,
		oidcIssuer: m.instance_provider_issuer_invalid,
		oidcClientId: m.instance_provider_client_id_invalid,
		oidcClientSecret: m.instance_provider_secret_required,
		mailFrom: m.instance_mail_from_invalid,
		testTo: m.instance_test_to_invalid
	};
	const problem = (field: keyof Schema) =>
		$errors[field] ? (errorText[field]?.() ?? m.instance_field_invalid()) : null;
</script>

{#snippet pinnedNote(field: string)}
	{#if pinned.has(field)}
		<Badge tone="outline" class="self-start">{m.instance_pinned()}</Badge>
	{/if}
{/snippet}

{#snippet fieldError(text: string | null)}
	{#if text}<FieldError match>{text}</FieldError>{/if}
{/snippet}

{#if $message?.kind === 'restarting'}
	<Card padding="lg" class="flex flex-col items-start gap-5" role="status" data-testid="restarting">
		<Spinner size="lg" decorative />
		<h2 class="text-3xl">{m.instance_restarting_title()}</h2>
		<p class="text-xl">{m.instance_restarting_body()}</p>
		{#if slow}
			<Alert kind="info">{m.instance_restart_slow()}</Alert>
		{/if}
	</Card>
{:else}
	<form method="POST" action="?/settings" use:enhance class="flex flex-col gap-8" novalidate>
		{#if !data.canSave}
			<Alert kind="error">{m.instance_not_savable()}</Alert>
		{/if}

		<Card padding="lg" class="flex flex-col gap-6">
			<h2 class="flex items-center gap-3 text-2xl">
				<Tag aria-hidden="true" class="size-6 text-navy" />
				{m.instance_section_name()}
			</h2>
			<Field invalid={!!problem('appName')}>
				<FieldLabel>{m.instance_name_label()}</FieldLabel>
				<FieldDescription>{m.instance_name_hint()}</FieldDescription>
				{@render pinnedNote('appName')}
				<Input
					name="appName"
					class="max-w-field"
					required
					maxlength={60}
					readOnly={pinned.has('appName')}
					bind:value={$form.appName}
				/>
				{@render fieldError(problem('appName'))}
			</Field>
		</Card>

		<Card padding="lg" class="flex flex-col gap-6">
			<h2 class="flex items-center gap-3 text-2xl">
				<Globe aria-hidden="true" class="size-6 text-navy" />
				{m.instance_section_address()}
			</h2>
			<Field invalid={!!problem('origin')}>
				<FieldLabel>{m.instance_origin_label()}</FieldLabel>
				<FieldDescription>{m.instance_origin_hint()}</FieldDescription>
				{@render pinnedNote('origin')}
				<Input
					name="origin"
					class="max-w-field-long"
					type="url"
					inputmode="url"
					autocomplete="url"
					required
					readOnly={pinned.has('origin')}
					bind:value={$form.origin}
				/>
				{@render fieldError(problem('origin'))}
			</Field>
			<p class="text-ink-muted">{m.instance_origin_change_note()}</p>
		</Card>

		{#if !signups}
			<!-- The Admin tab saves the sign-ups apart; these keep the configured first value. -->
			<input type="hidden" name="signups" value={$form.signups} />
			<input type="hidden" name="signupAllow" value={$form.signupAllow} />
		{:else}
			<Card padding="lg" class="flex flex-col gap-6">
				<h2 class="flex items-center gap-3 text-2xl">
					<Users aria-hidden="true" class="size-6 text-navy" />
					{m.instance_section_signups()}
				</h2>
				<FieldSet>
					<FieldLegend>{m.instance_signups_label()}</FieldLegend>
					{@render pinnedNote('signups')}
					<div class="grid max-w-choices gap-4 sm:grid-cols-2">
						<RadioCard
							name="signups"
							value="invite-only"
							bind:group={$form.signups}
							disabled={pinned.has('signups')}
							title={m.instance_signups_invite()}
							description={m.instance_signups_invite_hint()}
						/>
						<RadioCard
							name="signups"
							value="open"
							bind:group={$form.signups}
							disabled={pinned.has('signups')}
							title={m.instance_signups_open()}
							description={m.instance_signups_open_hint()}
						/>
					</div>
				</FieldSet>
				{#if $form.signups === 'invite-only'}
					<Field invalid={!!problem('signupAllow')}>
						<FieldLabel>{m.instance_allow_label()}</FieldLabel>
						<FieldDescription>{m.instance_allow_hint()}</FieldDescription>
						{@render pinnedNote('signupAllow')}
						<Textarea
							name="signupAllow"
							rows={3}
							class="min-h-24 max-w-field-long"
							readOnly={pinned.has('signupAllow')}
							placeholder="ana@example.com, @example.org"
							bind:value={$form.signupAllow}
						/>
						{@render fieldError(problem('signupAllow'))}
					</Field>
				{:else}
					<input type="hidden" name="signupAllow" value={$form.signupAllow} />
				{/if}
			</Card>
		{/if}

		<Card padding="lg" class="flex flex-col gap-6">
			<h2 class="flex items-center gap-3 text-2xl">
				<LogIn aria-hidden="true" class="size-6 text-navy" />
				{m.instance_section_provider()}
			</h2>
			<p class="text-lg text-ink-soft">{m.instance_provider_intro()}</p>
			<FieldSet>
				<FieldLegend>{m.instance_provider_label()}</FieldLegend>
				{@render pinnedNote('signInProvider')}
				<div class="grid max-w-choices gap-4 sm:grid-cols-3">
					<RadioCard
						name="signInProvider"
						value="off"
						bind:group={$form.signInProvider}
						disabled={pinned.has('signInProvider')}
						title={m.instance_provider_off()}
						description={m.instance_provider_off_hint()}
					/>
					<RadioCard
						name="signInProvider"
						value="google"
						bind:group={$form.signInProvider}
						disabled={pinned.has('signInProvider')}
						title={m.instance_provider_google()}
						description={m.instance_provider_google_hint()}
					/>
					<RadioCard
						name="signInProvider"
						value="oidc"
						bind:group={$form.signInProvider}
						disabled={pinned.has('signInProvider')}
						title={m.instance_provider_oidc()}
						description={m.instance_provider_oidc_hint()}
					/>
				</div>
			</FieldSet>
			{#if $form.signInProvider !== 'off'}
				{#if $form.signInProvider === 'oidc'}
					<div class="grid max-w-choices gap-6 sm:grid-cols-2">
						<Field invalid={!!problem('oidcIssuer')}>
							<FieldLabel>{m.instance_provider_issuer()}</FieldLabel>
							<FieldDescription>{m.instance_provider_issuer_hint()}</FieldDescription>
							{@render pinnedNote('oidcIssuer')}
							<Input
								name="oidcIssuer"
								type="url"
								inputmode="url"
								autocomplete="off"
								placeholder="https://id.example.com/realms/home"
								readOnly={pinned.has('oidcIssuer')}
								bind:value={$form.oidcIssuer}
							/>
							{@render fieldError(problem('oidcIssuer'))}
						</Field>
						<Field>
							<FieldLabel>{m.instance_provider_name()}</FieldLabel>
							<FieldDescription>{m.instance_provider_name_hint()}</FieldDescription>
							{@render pinnedNote('oidcName')}
							<Input
								name="oidcName"
								autocomplete="off"
								maxlength={40}
								readOnly={pinned.has('oidcName')}
								bind:value={$form.oidcName}
							/>
						</Field>
					</div>
				{/if}
				<div class="grid max-w-choices gap-6 sm:grid-cols-2">
					<Field invalid={!!problem('oidcClientId')}>
						<FieldLabel>{m.instance_provider_client_id()}</FieldLabel>
						{@render pinnedNote('oidcClientId')}
						<Input
							name="oidcClientId"
							autocomplete="off"
							readOnly={pinned.has('oidcClientId')}
							bind:value={$form.oidcClientId}
						/>
						{@render fieldError(problem('oidcClientId'))}
					</Field>
					<Field invalid={!!problem('oidcClientSecret')}>
						<FieldLabel>{m.instance_provider_client_secret()}</FieldLabel>
						{#if data.hasProviderSecret}
							<FieldDescription>{m.instance_provider_secret_saved()}</FieldDescription>
						{/if}
						{@render pinnedNote('oidcClientSecret')}
						<Input
							name="oidcClientSecret"
							type="password"
							autocomplete="new-password"
							readOnly={pinned.has('oidcClientSecret')}
							bind:value={$form.oidcClientSecret}
						/>
						{@render fieldError(problem('oidcClientSecret'))}
					</Field>
				</div>
				<CopyField
					label={m.instance_provider_redirect()}
					value={redirectUri}
					class="max-w-field-long"
				/>
			{/if}
		</Card>

		<Card padding="lg" class="flex flex-col gap-6">
			<h2 class="flex items-center gap-3 text-2xl">
				<UsersRound aria-hidden="true" class="size-6 text-navy" />
				{m.instance_section_teams()}
			</h2>
			<p class="text-lg text-ink-soft">{m.instance_teams_intro()}</p>
			<FieldSet>
				<FieldLegend>{m.instance_teams_label()}</FieldLegend>
				{@render pinnedNote('teamCreation')}
				<div class="grid max-w-choices gap-4 sm:grid-cols-3">
					<RadioCard
						name="teamCreation"
						value="admin"
						bind:group={$form.teamCreation}
						disabled={pinned.has('teamCreation')}
						title={m.instance_teams_admin()}
						description={m.instance_teams_admin_hint()}
					/>
					<RadioCard
						name="teamCreation"
						value="everyone"
						bind:group={$form.teamCreation}
						disabled={pinned.has('teamCreation')}
						title={m.instance_teams_everyone()}
						description={m.instance_teams_everyone_hint()}
					/>
					<RadioCard
						name="teamCreation"
						value="off"
						bind:group={$form.teamCreation}
						disabled={pinned.has('teamCreation')}
						title={m.instance_teams_off()}
						description={m.instance_teams_off_hint()}
					/>
				</div>
			</FieldSet>
		</Card>

		<Card padding="lg" class="flex flex-col gap-6">
			<h2 class="flex items-center gap-3 text-2xl">
				<Mail aria-hidden="true" class="size-6 text-navy" />
				{m.instance_section_mail()}
			</h2>
			<FieldSet>
				<FieldLegend>{m.instance_mail_label()}</FieldLegend>
				{@render pinnedNote('mail')}
				<div class="grid max-w-choices gap-4 sm:grid-cols-2">
					<RadioCard
						name="mail"
						value="smtp"
						bind:group={$form.mail}
						disabled={pinned.has('mail')}
						title={m.instance_mail_smtp()}
						description={m.instance_mail_smtp_hint()}
					/>
					<RadioCard
						name="mail"
						value="log"
						bind:group={$form.mail}
						disabled={pinned.has('mail')}
						title={m.instance_mail_log()}
						description={m.instance_mail_log_hint()}
					/>
				</div>
			</FieldSet>

			{#if $form.mail === 'log'}
				<Alert
					kind="error"
					title={m.instance_mail_log_warning_title()}
					data-testid="log-mode-warning"
				>
					{m.instance_mail_log_warning_body()}
				</Alert>
			{:else}
				<div class="grid max-w-choices gap-6 sm:grid-cols-[1fr_10rem]">
					<Field invalid={!!problem('smtpHost')}>
						<FieldLabel>{m.instance_smtp_host()}</FieldLabel>
						{@render pinnedNote('smtpHost')}
						<Input
							name="smtpHost"
							autocomplete="off"
							placeholder="smtp.example.com"
							readOnly={pinned.has('smtpHost')}
							bind:value={$form.smtpHost}
						/>
						{@render fieldError(problem('smtpHost'))}
					</Field>
					<Field invalid={!!problem('smtpPort')}>
						<FieldLabel>{m.instance_smtp_port()}</FieldLabel>
						{@render pinnedNote('smtpPort')}
						<!-- A native number field: the ui-sdk Number Input submits its value only once hydrated. -->
						<FieldControl>
							{#snippet render({ props })}
								<input
									{...props}
									name="smtpPort"
									type="number"
									inputmode="numeric"
									min={1}
									max={65535}
									readonly={pinned.has('smtpPort')}
									bind:value={$form.smtpPort}
								/>
							{/snippet}
						</FieldControl>
						{@render fieldError(problem('smtpPort'))}
					</Field>
				</div>
				<FieldSet>
					<FieldLegend>{m.instance_smtp_security()}</FieldLegend>
					{@render pinnedNote('smtpSecurity')}
					<div class="grid max-w-choices gap-4 sm:grid-cols-2">
						<RadioCard
							name="smtpSecurity"
							value="starttls"
							bind:group={$form.smtpSecurity}
							disabled={pinned.has('smtpSecurity')}
							title={m.instance_smtp_starttls()}
						/>
						<RadioCard
							name="smtpSecurity"
							value="tls"
							bind:group={$form.smtpSecurity}
							disabled={pinned.has('smtpSecurity')}
							title={m.instance_smtp_tls()}
						/>
					</div>
				</FieldSet>
				<div class="grid max-w-choices gap-6 sm:grid-cols-2">
					<Field>
						<FieldLabel>{m.instance_smtp_user()}</FieldLabel>
						<FieldDescription>{m.instance_smtp_user_hint()}</FieldDescription>
						{@render pinnedNote('smtpUser')}
						<Input
							name="smtpUser"
							autocomplete="off"
							readOnly={pinned.has('smtpUser')}
							bind:value={$form.smtpUser}
						/>
					</Field>
					<Field invalid={!!problem('smtpPass')}>
						<FieldLabel>{m.instance_smtp_pass()}</FieldLabel>
						{#if data.hasSmtpPassword}
							<FieldDescription>{m.instance_smtp_pass_saved()}</FieldDescription>
						{/if}
						{@render pinnedNote('smtpPass')}
						<Input
							name="smtpPass"
							type="password"
							autocomplete="new-password"
							readOnly={pinned.has('smtpPass')}
							bind:value={$form.smtpPass}
						/>
						{@render fieldError(problem('smtpPass'))}
					</Field>
				</div>
				<Field invalid={!!problem('mailFrom')}>
					<FieldLabel>{m.instance_mail_from()}</FieldLabel>
					<FieldDescription>{m.instance_mail_from_hint()}</FieldDescription>
					{@render pinnedNote('mailFrom')}
					<Input
						name="mailFrom"
						class="max-w-field"
						autocomplete="off"
						readOnly={pinned.has('mailFrom')}
						bind:value={$form.mailFrom}
					/>
					{@render fieldError(problem('mailFrom'))}
				</Field>

				<div class="flex flex-col gap-4 rounded-card border border-dashed border-line-strong p-5">
					<Field invalid={!!problem('testTo')}>
						<FieldLabel>{m.instance_test_to()}</FieldLabel>
						<Input
							name="testTo"
							class="max-w-field"
							type="email"
							autocomplete="email"
							inputmode="email"
							bind:value={$form.testTo}
						/>
						{@render fieldError(problem('testTo'))}
					</Field>
					<Button
						type="submit"
						data-variant="secondary"
						formaction="?/testEmail"
						disabled={$submitting}
						class="self-start"
					>
						{m.instance_test_submit()}
					</Button>
					{#if $message?.kind === 'test-sent'}
						<Alert kind="success">{m.instance_test_sent({ to: $message.to })}</Alert>
					{:else if $message?.kind === 'test-failed'}
						<Alert kind="error" title={m.instance_test_failed_title()}>
							{m.instance_test_failed_body({ reason: $message.reason })}
						</Alert>
					{:else if $message?.kind === 'test-needs-address'}
						<Alert kind="error">{m.instance_test_needs_address()}</Alert>
					{/if}
				</div>
			{/if}
		</Card>

		{#if $message?.kind === 'saved'}
			<Alert kind="success">{m.instance_saved()}</Alert>
		{:else if $message?.kind === 'restart-by-hand'}
			<Alert kind="info">{m.instance_restart_by_hand()}</Alert>
		{:else if $message?.kind === 'not-savable'}
			<Alert kind="error">{m.instance_not_savable()}</Alert>
		{:else if $message?.kind === 'other-processes'}
			<Alert kind="error">{m.instance_other_processes()}</Alert>
		{:else if $message?.kind === 'sign-in-again' && !recent}
			<Alert kind="error" data-testid="settings-sign-in-again">{m.instance_reauth_needed()}</Alert>
		{/if}
		{#if unreachable || $message?.kind === 'address-unverified'}
			<Alert kind="error" data-testid="address-unverified">{m.instance_address_unverified()}</Alert>
		{/if}

		<Button
			data-variant="primary"
			type="submit"
			disabled={$submitting || !data.canSave}
			class="self-start"
		>
			{#if $submitting}
				<Spinner size="sm" decorative />
				{m.instance_saving()}
			{:else}
				{submitLabel}
			{/if}
		</Button>
	</form>
{/if}
