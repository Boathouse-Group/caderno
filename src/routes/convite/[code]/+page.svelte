<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Landing from '#lib/components/site/Landing.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const app = PUBLIC_APP_NAME;
</script>

<Landing
	head={m.invite_head()}
	meta={m.invite_meta({ app })}
	title={data.inviterName
		? m.invite_title_named({ name: data.inviterName, app })
		: m.invite_title({ app })}
	lead={m.invite_lead({ app })}
	cta={{ href: resolve('/login'), label: m.invite_cta() }}
	sections={[
		{ title: m.home_step_1_title(), body: m.home_step_1_body() },
		{ title: m.home_step_2_title(), body: m.home_step_2_body() },
		{ title: m.home_step_3_title(), body: m.home_step_3_body() }
	]}
>
	{#snippet hero()}
		{#if !data.valid}
			<Alert class="max-w-2xl">{m.invite_unknown()}</Alert>
		{/if}
	{/snippet}
</Landing>
