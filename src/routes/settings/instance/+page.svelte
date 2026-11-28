<script lang="ts">
	import { enhance } from '$app/forms';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { m } from '#lib/paraglide/messages.js';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import InstanceSettingsForm from '#lib/components/instance/InstanceSettingsForm.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const sent = $derived(form && 'signInAgain' in form ? form.signInAgain : null);
	let passkeyBusy = $state(false);
	let passkeyFailed = $state(false);

	/** A passkey sign-in is a new session: the page then loads again, with the settings open. */
	async function confirmWithPasskey() {
		passkeyBusy = true;
		passkeyFailed = false;
		try {
			const { authClient } = await import('#lib/auth-client.ts');
			const result = await authClient.signIn.passkey();
			if (result.error) {
				passkeyFailed = true;
				return;
			}
			window.location.reload();
		} catch {
			passkeyFailed = true;
		} finally {
			passkeyBusy = false;
		}
	}
</script>

<svelte:head>
	<title>{m.settings_tab_instance()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-8">
	<div class="flex flex-col gap-3">
		<h2 class="text-3xl">{m.instance_admin_title()}</h2>
		<p class="text-xl text-ink-soft">{m.instance_admin_intro()}</p>
	</div>

	{#if !data.freshSignIn}
		<Card padding="lg" class="flex flex-col gap-5" data-testid="sign-in-again-card">
			<h3 class="flex items-center gap-3 text-2xl">
				<ShieldCheck aria-hidden="true" class="size-6 text-navy" />
				{m.instance_reauth_title()}
			</h3>
			<p class="text-lg text-ink-soft">
				{m.instance_reauth_body({ minutes: data.freshMinutes })}
			</p>
			{#if sent === 'sent'}
				<Alert kind="success" data-testid="sign-in-again-sent">
					{m.instance_reauth_sent({ email: data.email })}
				</Alert>
			{:else if sent === 'limited'}
				<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
			{:else if sent === 'error'}
				<Alert kind="error">{m.login_error_body()}</Alert>
			{/if}
			<div class="flex flex-wrap gap-3">
				<form method="POST" action="?/signInAgain" use:enhance>
					<Button data-variant="primary" type="submit" data-testid="sign-in-again">
						{m.instance_reauth_link()}
					</Button>
				</form>
				<Button
					type="button"
					data-variant="secondary"
					disabled={passkeyBusy}
					onclick={confirmWithPasskey}
					pendingAnnouncement={m.common_loading()}
				>
					{#if passkeyBusy}<Spinner size="sm" decorative />{:else}<KeyRound
							aria-hidden="true"
							class="size-5"
						/>{/if}
					{m.instance_reauth_passkey()}
				</Button>
			</div>
			{#if passkeyFailed}
				<p class="text-lg text-danger" role="alert">{m.login_passkey_failed()}</p>
			{/if}
		</Card>
	{/if}

	<InstanceSettingsForm data={data.settings} submitLabel={m.instance_admin_submit()} />
</div>
