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
	head={m.projects_head()}
	meta={m.projects_meta({ app: PUBLIC_APP_NAME })}
	eyebrow={m.site_eyebrow_uses()}
	title={m.projects_title()}
	lead={m.projects_lead()}
	cta={{
		href: data.user ? resolve('/(notebook)/notes') : resolve('/login'),
		label: m.site_cta_open()
	}}
	sections={[
		{ title: m.projects_1_title(), body: m.projects_1_body() },
		{ title: m.projects_2_title(), body: m.projects_2_body() },
		{
			title: m.projects_3_title(),
			body: m.projects_3_body(),
			link: {
				href: resolve('/modelos/[name]', { name: 'personal-project' }),
				label: m.projects_3_link()
			}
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
