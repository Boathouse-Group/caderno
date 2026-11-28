<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import PlayCircle from '@lucide/svelte/icons/circle-play';
	import { m } from '#lib/paraglide/messages.js';
	import { Button } from '@ui-sdk/svelte/button';
	import ConnectionGuide from '#lib/components/guides/ConnectionGuide.svelte';
	import { connectionGuide } from '#lib/onboarding/guides.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const app = PUBLIC_APP_NAME;
	const guide = $derived(connectionGuide(data.client, data.guide));
</script>

<svelte:head>
	<title>{m.guide_title({ client: guide.name, app })}</title>
	<meta name="description" content={m.guide_meta({ client: guide.name, app })} />
</svelte:head>

{#snippet video()}
	<!-- A short video per client comes later; the space is kept. -->
	<div class="grid aspect-video place-items-center rounded-card bg-sky text-ink" aria-hidden="true">
		<PlayCircle class="size-14" />
	</div>
{/snippet}

<div class="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-14 sm:px-8">
	<ConnectionGuide {guide} connectorUrl={data.guide.connectorUrl} level={1} media={video} />

	{#if !data.signedIn}
		<div>
			<Button data-variant="primary">
				{#snippet render({ props })}
					<a {...props} type={undefined} href={resolve('/login')}>{m.landing_cta_start()}</a>
				{/snippet}
			</Button>
		</div>
	{/if}
</div>
