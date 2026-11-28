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
	head={m.back_head()}
	meta={m.back_meta({ app: PUBLIC_APP_NAME })}
	title={m.back_title()}
	lead={m.back_lead()}
	cta={data.user
		? { href: resolve('/(notebook)/notes'), label: m.site_cta_open() }
		: { href: resolve('/login'), label: m.back_cta() }}
	sections={[
		{ title: m.back_1_title(), body: m.back_1_body() },
		{ title: m.back_2_title(), body: m.back_2_body() }
	]}
>
	<section class="border-t border-line">
		<div class="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-16 sm:px-8">
			<h2 class="text-2xl">{m.site_guides_label()}</h2>
			<GuideLinks />
		</div>
	</section>
</Landing>
