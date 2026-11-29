<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{m.account_deleted_title()} · {PUBLIC_APP_NAME}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pt-4.5 pb-12 sm:px-8">
	<h1 class="text-4xl sm:text-5xl">{m.account_deleted_title()}</h1>
	<Card padding="lg" class="flex flex-col gap-5" data-testid="account-deleted">
		<p class="text-lg">{m.account_deleted_body({ app: PUBLIC_APP_NAME })}</p>
		{#if !data.emailFailed}
			<p class="text-lg text-ink-soft">{m.account_deleted_email()}</p>
		{/if}
		<div>
			<Button data-variant="secondary">
				{#snippet render({ props })}
					<a {...props} type={undefined} href={resolve('/')}>{m.account_deleted_home()}</a>
				{/snippet}
			</Button>
		</div>
	</Card>
</div>
