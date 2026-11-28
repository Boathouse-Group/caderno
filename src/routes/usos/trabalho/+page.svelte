<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import Landing from '#lib/components/site/Landing.svelte';
	import GuideLinks from '#lib/components/site/GuideLinks.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<Landing
	head={m.work_head()}
	meta={m.work_meta({ app: PUBLIC_APP_NAME })}
	eyebrow={m.site_eyebrow_uses()}
	title={m.work_title()}
	lead={m.work_lead()}
	cta={{
		href: data.user ? resolve('/(notebook)/notes') : resolve('/login'),
		label: m.site_cta_open()
	}}
	sections={[
		{ title: m.work_1_title(), body: m.work_1_body() },
		{ title: m.work_2_title(), body: m.work_2_body() },
		{
			title: m.work_3_title(),
			body: m.work_3_body(),
			link: { href: resolve('/equipas'), label: m.site_link_teams() }
		}
	]}
>
	{#snippet hero()}
		<div class="flex flex-col gap-3">
			<p class="text-lg text-ink-soft">{m.site_works_with()}</p>
			<GuideLinks />
		</div>
	{/snippet}
</Landing>
