<script lang="ts">
	import type { Snippet } from 'svelte';
	import { enhance, type ActionResult, type SubmitFunction } from '$app/forms';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Mail from '@lucide/svelte/icons/mail';
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldDescription, FieldError, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { m } from '#lib/paraglide/messages.js';
	import { SIGN_IN_CODE_LENGTH, SIGN_IN_MINUTES } from '#lib/schemas/auth.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import { page } from '$app/state';
	import type { RecentAnswer } from '#lib/server/admin/recent-sign-in.ts';
	import { actionOn } from '#lib/action-url.ts';

	/**
	 * The two ways to sign in again without leaving the tab: a passkey, or a code by email
	 * (never a link). In the window with scripts; on the page itself without them.
	 */
	interface Props {
		email: string;
		hasPasskey: boolean;
		/** The answer of the last step, when the page came back from a post without scripts. */
		answer?: RecentAnswer | null;
		/** A new sign-in happened: the action goes on. */
		onconfirmed?: () => void;
		/** What to do next once confirmed without scripts; make the change again by default. */
		confirmedText?: string;
		/** Fields (hidden inputs) that every step posts along, for a page that must keep its form. */
		carry?: Snippet;
	}

	let {
		email,
		hasPasskey,
		answer: posted = null,
		onconfirmed,
		confirmedText,
		carry
	}: Props = $props();

	let answer = $derived<RecentAnswer | null>(posted);
	let step = $derived<'start' | 'code'>(
		posted && posted !== 'confirmed' && posted !== 'limited' ? 'code' : 'start'
	);
	let busy = $state(false);
	let code = $state('');
	let passkeyFailed = $state(false);

	const failure = $derived(
		answer === 'limited'
			? m.rate_limited()
			: answer === 'malformed'
				? m.login_code_invalid({ length: SIGN_IN_CODE_LENGTH })
				: answer === 'invalid'
					? m.login_code_invalid_or_expired()
					: answer === 'attempts'
						? m.login_code_attempts()
						: answer === 'error' || answer === 'failed' || answer === 'closed'
							? m.login_code_failed()
							: null
	);

	/** A passkey sign-in is a new session, set by Better Auth's answer. */
	async function usePasskey() {
		busy = true;
		passkeyFailed = false;
		try {
			const { authClient } = await import('#lib/auth-client.ts');
			const result = await authClient.signIn.passkey();
			if (result.error) passkeyFailed = true;
			else onconfirmed?.();
		} catch {
			passkeyFailed = true;
		} finally {
			busy = false;
		}
	}

	const recentOf = (result: ActionResult): RecentAnswer | undefined =>
		result.type === 'success' || result.type === 'failure'
			? (result.data?.recent as RecentAnswer | undefined)
			: undefined;

	/** The steps post to the page's own actions and stay in place: nothing reloads. */
	const sendCode: SubmitFunction = () => {
		busy = true;
		return ({ result }) => {
			busy = false;
			answer = recentOf(result) ?? 'error';
			if (result.type === 'success') step = 'code';
		};
	};

	const confirmCode: SubmitFunction = () => {
		busy = true;
		return ({ result }) => {
			busy = false;
			code = '';
			if (result.type === 'success') {
				answer = null;
				step = 'start';
				onconfirmed?.();
				return;
			}
			answer = recentOf(result) ?? 'failed';
		};
	};
</script>

<div class="flex flex-col gap-5" data-testid="recent-sign-in">
	{#if answer === 'confirmed'}
		<Alert kind="success" data-testid="recent-sign-in-confirmed">
			{confirmedText ?? m.admin_reauth_confirmed()}
		</Alert>
	{:else if step === 'start'}
		{#if failure}<Alert kind="error">{failure}</Alert>{/if}
		<div class="flex flex-wrap gap-3">
			{#if hasPasskey}
				<Button
					type="button"
					data-variant="primary"
					disabled={busy}
					onclick={usePasskey}
					pendingAnnouncement={m.common_loading()}
					data-testid="recent-sign-in-passkey"
				>
					{#if busy}<Spinner size="sm" decorative />{:else}<KeyRound
							aria-hidden="true"
							class="size-5"
						/>{/if}
					{m.instance_reauth_passkey()}
				</Button>
			{/if}
			<form method="POST" action={actionOn(page.url, 'sendCode')} use:enhance={sendCode}>
				{@render carry?.()}
				<Button
					type="submit"
					data-variant={hasPasskey ? 'secondary' : 'primary'}
					disabled={busy}
					data-testid="recent-sign-in-send"
				>
					<Mail aria-hidden="true" class="size-5" />
					{hasPasskey ? m.admin_reauth_send_code_instead() : m.admin_reauth_send_code()}
				</Button>
			</form>
		</div>
		{#if passkeyFailed}
			<p class="text-lg text-danger" role="alert">{m.admin_reauth_passkey_failed()}</p>
		{/if}
	{:else}
		<p class="text-lg" data-testid="recent-sign-in-sent">{m.admin_reauth_code_sent({ email })}</p>
		<form
			method="POST"
			action={actionOn(page.url, 'confirmCode')}
			use:enhance={confirmCode}
			class="flex flex-col gap-4"
		>
			{@render carry?.()}
			<Field invalid={!!failure}>
				<FieldLabel>{m.login_code_label()}</FieldLabel>
				<FieldDescription>
					{m.login_code_hint({ length: SIGN_IN_CODE_LENGTH, minutes: SIGN_IN_MINUTES })}
				</FieldDescription>
				<Input
					name="code"
					required
					autocomplete="one-time-code"
					inputmode="numeric"
					maxlength={20}
					class="max-w-40"
					bind:value={code}
				/>
				{#if failure}<FieldError match>{failure}</FieldError>{/if}
			</Field>
			<div class="flex flex-wrap gap-3">
				<Button
					type="submit"
					data-variant="primary"
					disabled={busy}
					data-testid="recent-sign-in-confirm"
				>
					{#if busy}<Spinner size="sm" decorative />{/if}
					{m.admin_reauth_confirm()}
				</Button>
			</div>
		</form>
		<form method="POST" action={actionOn(page.url, 'sendCode')} use:enhance={sendCode}>
			{@render carry?.()}
			<Button type="submit" data-variant="ghost" disabled={busy}>{m.login_code_new()}</Button>
		</form>
	{/if}
</div>
