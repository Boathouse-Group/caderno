<script lang="ts">
	import { enhance } from '$app/forms';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const done = $derived(Boolean(form?.done) || !data.subscribed);
	const releases = $derived(data.list === 'releases');
	const title = $derived(releases ? m.unsubscribe_releases_title() : m.unsubscribe_title());
</script>

<svelte:head>
	<title>{title} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="mx-auto flex w-full max-w-xl flex-col gap-6 px-4 py-16">
	<h1 class="text-4xl">{title}</h1>
	{#if done}
		<Alert kind="success" data-testid="unsubscribed">
			{releases ? m.unsubscribe_releases_done() : m.unsubscribe_done()}
		</Alert>
	{:else}
		<Card padding="lg" class="flex flex-col gap-5">
			<p class="text-lg">
				{releases
					? m.unsubscribe_releases_body({ app: PUBLIC_APP_NAME })
					: m.unsubscribe_body({ app: PUBLIC_APP_NAME })}
			</p>
			<form method="POST" use:enhance>
				<Button data-variant="primary" type="submit" data-testid="unsubscribe-confirm">
					{m.unsubscribe_confirm()}
				</Button>
			</form>
		</Card>
	{/if}
</div>
