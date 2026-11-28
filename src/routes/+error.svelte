<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';

	// Plain words for each kind of failure. The raw error never reaches the page.
	const kind = $derived(
		page.status === 404
			? 'missing'
			: page.status === 401
				? 'signed-out'
				: page.status === 403
					? 'forbidden'
					: page.status >= 500
						? 'server'
						: 'other'
	);
	const title = $derived(
		kind === 'missing'
			? m.error_not_found_title()
			: kind === 'signed-out'
				? m.error_signed_out_title()
				: kind === 'forbidden'
					? m.error_forbidden_title()
					: m.error_title()
	);
	const body = $derived(
		kind === 'missing'
			? m.error_not_found_body()
			: kind === 'signed-out'
				? m.error_signed_out_body()
				: kind === 'forbidden'
					? m.error_forbidden_body()
					: kind === 'server'
						? m.error_server_body()
						: m.error_body()
	);
	const signedIn = $derived(Boolean(page.data.user));
</script>

<svelte:head>
	<title>{title} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-1 items-start justify-center px-4 py-16 sm:py-24">
	<Card class="flex w-full max-w-xl flex-col items-start gap-5" padding="lg">
		<span
			aria-hidden="true"
			class="grid size-16 place-items-center rounded-card bg-sky font-display text-xl font-semibold text-ink"
		>
			{page.status}
		</span>
		<h1 class="text-4xl" data-testid="error-title">{title}</h1>
		<p class="text-xl text-ink-soft">{body}</p>
		<div class="flex flex-wrap gap-4">
			{#if kind === 'signed-out'}
				<Button data-variant="primary">
					{#snippet render({ props })}
						<a {...props} type={undefined} href={resolve('/login')}>{m.nav_sign_in()}</a>
					{/snippet}
				</Button>
			{:else if signedIn}
				<Button data-variant="primary">
					{#snippet render({ props })}
						<a {...props} type={undefined} href={resolve('/(notebook)/notes')}>{m.notes_go()}</a>
					{/snippet}
				</Button>
			{:else}
				<Button data-variant="primary">
					{#snippet render({ props })}
						<a {...props} type={undefined} href={resolve('/')}>{m.error_home()}</a>
					{/snippet}
				</Button>
			{/if}
			<Button data-variant="secondary" onclick={() => history.back()}>{m.error_back()}</Button>
		</div>
	</Card>
</div>
