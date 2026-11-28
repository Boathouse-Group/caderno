<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import Landing from '#lib/components/site/Landing.svelte';
	import type { PageProps } from './$types';

	// Temporary page, for the first people who try the app and give feedback.
	let { data }: PageProps = $props();

	const app = PUBLIC_APP_NAME;
</script>

<Landing
	head={m.founders_head()}
	meta={m.founders_meta({ app })}
	title={m.founders_title({ app })}
	lead={m.founders_lead({ app })}
	cta={{
		href: data.user ? resolve('/(notebook)/notes') : resolve('/login'),
		label: m.site_cta_open()
	}}
	sections={[
		{ title: m.founders_1_title(), body: m.founders_1_body() },
		{ title: m.founders_2_title(), body: m.founders_2_body() },
		{ title: m.founders_3_title(), body: m.founders_3_body() }
	]}
/>
