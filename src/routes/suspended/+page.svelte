<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Download from '@lucide/svelte/icons/download';
	import { m } from '#lib/paraglide/messages.js';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{m.suspended_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pt-4.5 pb-12 sm:px-8">
	<h1 class="text-4xl sm:text-5xl">{m.suspended_title()}</h1>
	<Card padding="lg" class="flex flex-col gap-5" data-testid="suspended-notice">
		<p class="text-lg">{m.suspended_body({ app: PUBLIC_APP_NAME })}</p>
		{#if data.supportEmail}
			<p class="text-lg text-ink-soft">
				{m.suspended_contact({ email: data.supportEmail })}
			</p>
		{/if}
		{#if data.exportLimited}
			<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
		{/if}
		<div class="flex flex-wrap gap-3">
			<form method="POST" action={resolve('/export/notebook.zip')}>
				<Button data-variant="primary" type="submit" data-testid="export-zip">
					<Download aria-hidden="true" class="size-5" />
					{m.data_export_action()}
				</Button>
			</form>
			<form method="POST" action={resolve('/logout')}>
				<Button data-variant="secondary" type="submit">{m.nav_sign_out()}</Button>
			</form>
		</div>
	</Card>
</div>
