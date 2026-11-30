<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import type { Infer } from 'sveltekit-superforms';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { resolve } from '$app/paths';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import MailCheck from '@lucide/svelte/icons/mail-check';
	import { m } from '#lib/paraglide/messages.js';
	import {
		loginSchema,
		SIGN_IN_CODE_LENGTH,
		SIGN_IN_MINUTES,
		signInCodeSchema
	} from '#lib/schemas/auth.ts';
	import { providerRefusalText, signupHintText } from '#lib/sign-in-text.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import Checkbox from '#lib/components/ui/Checkbox.svelte';
	import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import type { PasskeyAutofill } from '#lib/passkey-autofill.ts';
	import type { PageProps } from './$types';

	type LoginMessage =
		{ kind: 'sent'; email: string; again: boolean } | { kind: 'error' } | { kind: 'limited' };
	type CodeMessage = {
		kind: 'invalid' | 'attempts' | 'closed' | 'failed' | 'limited';
	};

	let { data }: PageProps = $props();

	const { form, errors, enhance, submitting, message } = superForm<
		Infer<typeof loginSchema>,
		LoginMessage
	>(
		untrack(() => data.form),
		{ validators: zod4Client(loginSchema), resetForm: false }
	);

	const {
		form: codeForm,
		errors: codeErrors,
		enhance: codeEnhance,
		submitting: codeSubmitting,
		message: codeMessage
	} = superForm<Infer<typeof signInCodeSchema>, CodeMessage>(
		untrack(() => data.codeForm),
		{ validators: zod4Client(signInCodeSchema), resetForm: false }
	);

	/** The email went out (or would have): the page asks for its code. */
	const codeStep = $derived($codeForm.email !== '');

	const codeErrorText = $derived.by(() => {
		switch ($codeMessage?.kind) {
			case 'invalid':
				return m.login_code_invalid_or_expired();
			case 'attempts':
				return m.login_code_attempts();
			case 'closed':
				return providerRefusalText(data.signupNotice, PUBLIC_APP_NAME);
			case 'failed':
				return m.login_code_failed();
			case 'limited':
				return m.rate_limited();
			default:
				return null;
		}
	});

	/** A new email for the same address, from the code step; it keeps the consent given first. */
	function prepareResend() {
		$form.email = $codeForm.email;
		$form.resend = true;
		codeMessage.set(undefined);
	}

	/** Back to the email field. Without scripts, the form around the button opens a fresh page. */
	function changeEmail(event: MouseEvent) {
		event.preventDefault();
		message.set(undefined);
		codeMessage.set(undefined);
		$form.resend = false;
		codeForm.set({ email: '', code: '' });
	}

	const client = $derived(data.client);
	const title = $derived(client ? m.login_title_connect({ client: client.name }) : m.login_title());

	let passkeyBusy = $state(false);
	let passkeyFailed = $state(false);
	/** Signed in: the page loads again, and nothing starts in the meantime. */
	let leaving = $state(false);

	/** Passkeys in the email field's autofill, where the browser offers them. */
	let autofill = $state.raw<PasskeyAutofill | null>(null);

	onMount(() => {
		let gone = false;
		let instance: PasskeyAutofill | null = null;
		void import('#lib/passkey-autofill-browser.ts').then(({ passkeyAutofill }) => {
			if (gone) return;
			instance = passkeyAutofill({
				onSignedIn: () => {
					leaving = true;
					window.location.reload();
				},
				onFailed: () => (passkeyFailed = true)
			});
			autofill = instance;
		});
		return () => {
			gone = true;
			instance?.destroy();
		};
	});

	// The suggestions wait while the email is posted, the code step shows or the button runs.
	$effect(() => {
		if (!autofill) return;
		if (!codeStep && !$submitting && !passkeyBusy && !leaving) autofill.resume();
		else void autofill.stop();
	});

	/**
	 * Signs in with a passkey of this device. The page then loads again with the same query,
	 * and the server sends a signed-in person on, to the assistant's authorization if any.
	 */
	async function signInWithPasskey() {
		passkeyBusy = true;
		passkeyFailed = false;
		try {
			// The autofill request ends first, so its challenge never replaces this one.
			if ((await autofill?.stop()) === 'signed-in') return;
			const { authClient } = await import('#lib/auth-client.ts');
			const result = await authClient.signIn.passkey();
			if (result.error) {
				passkeyFailed = true;
				return;
			}
			leaving = true;
			window.location.reload();
		} catch {
			passkeyFailed = true;
		} finally {
			passkeyBusy = false;
		}
	}

	const signupHint = $derived(signupHintText(data.signupNotice, PUBLIC_APP_NAME));

	const signInErrorText = $derived(
		data.signInError === 'closed'
			? providerRefusalText(data.signupNotice, PUBLIC_APP_NAME)
			: data.signInError === 'unverified'
				? m.login_provider_unverified()
				: data.signInError === 'failed'
					? m.login_provider_failed()
					: null
	);
</script>

<svelte:head>
	<title>{m.login_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-1 items-start justify-center px-4 py-14 sm:py-24">
	<Card class="w-full max-w-xl" padding="lg">
		{#if codeStep}
			<div class="flex flex-col gap-6">
				<div class="flex flex-col items-start gap-5" role="status">
					<span
						aria-hidden="true"
						class="grid size-16 place-items-center rounded-card bg-selection text-navy"
					>
						<MailCheck class="size-8" />
					</span>
					<h1 class="text-4xl sm:text-5xl">{m.login_sent_title()}</h1>
					<p class="text-xl">
						{$message?.kind === 'sent' && $message.again
							? m.login_sent_body_again({ email: $codeForm.email })
							: m.login_sent_body({ email: $codeForm.email })}
					</p>
					<p class="text-lg text-ink-muted">{m.login_sent_hint()}</p>
					{#if data.signupNotice === 'opening-soon'}
						<!-- The same for every address, so it reveals nobody's account. -->
						<p class="text-lg text-ink-muted" data-testid="login-sent-opening-soon">
							{m.login_sent_opening_soon({ app: PUBLIC_APP_NAME })}
						</p>
					{/if}
				</div>

				{#if codeErrorText}
					<Alert kind="error" data-testid="code-error">{codeErrorText}</Alert>
				{:else if $message?.kind === 'error'}
					<!-- A new code was asked for and could not be sent. -->
					<Alert kind="error" title={m.login_error_title()}>{m.login_error_body()}</Alert>
				{:else if $message?.kind === 'limited'}
					<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
				{/if}

				<!-- No action attribute: the post keeps this address's query, an assistant's authorization too. -->
				<form method="POST" use:codeEnhance class="flex flex-col gap-6" novalidate>
					<input type="hidden" name="email" value={$codeForm.email} />
					<Field invalid={!!$codeErrors.code}>
						<FieldLabel>{m.login_code_label()}</FieldLabel>
						<FieldDescription>
							{m.login_code_hint({ length: SIGN_IN_CODE_LENGTH, minutes: SIGN_IN_MINUTES })}
						</FieldDescription>
						<Input
							name="code"
							type="text"
							autocomplete="one-time-code"
							inputmode="numeric"
							maxlength={12}
							required
							class="max-w-48"
							bind:value={$codeForm.code}
							data-testid="sign-in-code"
						/>
						{#if $codeErrors.code}
							<FieldError match>{m.login_code_invalid({ length: SIGN_IN_CODE_LENGTH })}</FieldError>
						{/if}
					</Field>
					<Button
						data-variant="primary"
						type="submit"
						disabled={$codeSubmitting}
						class="self-start"
						data-testid="sign-in-code-submit"
					>
						{#if $codeSubmitting}
							<Spinner size="sm" decorative />
							{m.login_code_checking()}
						{:else}
							{m.login_code_submit()}
						{/if}
					</Button>
				</form>

				<div class="flex flex-wrap gap-4 border-t border-line pt-6">
					<form method="POST" use:enhance>
						<input type="hidden" name="email" value={$codeForm.email} />
						<input type="hidden" name="resend" value="true" />
						<Button
							type="submit"
							data-variant="secondary"
							disabled={$submitting}
							onclick={prepareResend}
							data-testid="sign-in-code-new"
						>
							{m.login_code_new()}
						</Button>
					</form>
					<form method="GET" action={resolve('/login')}>
						{#each data.query as [name, value], i (i)}
							<input type="hidden" {name} {value} />
						{/each}
						<Button type="submit" data-variant="ghost" onclick={changeEmail}>
							{m.login_sent_again()}
						</Button>
					</form>
				</div>
			</div>
		{:else}
			<div class="flex flex-col gap-6">
				<div class="flex flex-col gap-3">
					<h1 class="text-4xl text-balance sm:text-5xl">{title}</h1>
					<p class="text-xl text-ink-soft">
						{client ? m.login_intro_connect({ client: client.name }) : m.login_intro()}
					</p>
				</div>

				{#if $message?.kind === 'error'}
					<Alert kind="error" title={m.login_error_title()}>{m.login_error_body()}</Alert>
				{:else if $message?.kind === 'limited'}
					<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
				{/if}
				{#if signInErrorText}
					<Alert kind="error" data-testid="sign-in-error">{signInErrorText}</Alert>
				{/if}

				<form method="POST" use:enhance class="flex flex-col gap-6" novalidate>
					<Field invalid={!!$errors.email}>
						<FieldLabel>{m.login_email_label()}</FieldLabel>
						<Input
							name="email"
							type="email"
							autocomplete="email webauthn"
							inputmode="email"
							required
							placeholder={m.login_email_placeholder()}
							bind:value={$form.email}
						/>
						{#if $errors.email}<FieldError match>{m.login_email_invalid()}</FieldError>{/if}
					</Field>
					<Checkbox
						name="marketing"
						label={m.login_marketing()}
						description={m.login_marketing_hint()}
						bind:checked={$form.marketing}
					/>
					<Button data-variant="primary" type="submit" disabled={$submitting} class="self-start">
						{#if $submitting}
							<Spinner size="sm" decorative />
							{m.login_sending()}
						{:else}
							{m.login_submit()}
						{/if}
					</Button>
				</form>
				<div class="flex flex-col gap-4 border-t border-line pt-6">
					<p class="text-lg text-ink-muted">{m.login_other_ways()}</p>
					<div class="flex flex-wrap gap-4">
						{#if data.provider}
							<!-- Only when a sign-in provider is configured. -->
							<form method="POST" action={data.providerAction}>
								<Button type="submit" data-variant="secondary" data-testid="provider-sign-in">
									{m.login_provider({ provider: data.provider.name })}
								</Button>
							</form>
						{/if}
						<Button
							type="button"
							data-variant="secondary"
							disabled={passkeyBusy}
							onclick={signInWithPasskey}
							pendingAnnouncement={m.common_loading()}
							data-testid="passkey-sign-in"
						>
							{#if passkeyBusy}<Spinner size="sm" decorative />{:else}<KeyRound
									aria-hidden="true"
									class="size-5"
								/>{/if}
							{m.login_passkey()}
						</Button>
					</div>
					{#if passkeyFailed}
						<p class="text-lg text-danger" role="alert" data-testid="passkey-error">
							{m.login_passkey_failed()}
						</p>
					{/if}
				</div>
				{#if signupHint}
					<p class="text-lg text-ink-muted" data-testid="login-signup-notice">{signupHint}</p>
				{/if}
				{#if data.reviewQuery !== null}
					<!-- Only when a review account is configured for the directories. -->
					<a
						href={resolve(`/login/review?${data.reviewQuery}`)}
						class="inline-flex min-h-11 items-center self-start text-sm text-ink-muted underline"
						data-testid="review-login-link"
					>
						{m.login_review_link()}
					</a>
				{/if}
			</div>
		{/if}
	</Card>
</div>
