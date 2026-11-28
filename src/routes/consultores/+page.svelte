<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import Landing from '#lib/components/site/Landing.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<Landing
	head={m.consultants_head()}
	meta={m.consultants_meta({ app: PUBLIC_APP_NAME })}
	title={m.consultants_title()}
	lead={m.consultants_lead()}
	cta={{
		href: data.user ? resolve('/(notebook)/notes') : resolve('/login'),
		label: m.site_cta_open()
	}}
	sections={[
		{ title: m.consultants_1_title(), body: m.consultants_1_body() },
		{ title: m.consultants_2_title(), body: m.consultants_2_body() },
		{ title: m.consultants_3_title(), body: m.consultants_3_body() }
	]}
/>
