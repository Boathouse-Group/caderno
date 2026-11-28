<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import Card from '#lib/components/ui/Card.svelte';
	import Landing from '#lib/components/site/Landing.svelte';
	import CompanyBand from '#lib/components/site/CompanyBand.svelte';
	import ContactForm from '#lib/components/site/ContactForm.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const app = PUBLIC_APP_NAME;
</script>

<Landing
	head={m.companies_head()}
	meta={m.companies_meta({ app })}
	title={m.companies_title({ app })}
	lead={m.companies_lead()}
	cta={data.contact
		? { href: '#contact', label: m.contact_title() }
		: { href: resolve('/self-hosted'), label: m.site_link_self_hosted() }}
	sections={[
		{
			title: m.companies_1_title(),
			body: m.companies_1_body(),
			link: { href: resolve('/self-hosted'), label: m.site_link_self_hosted() }
		},
		{ title: m.companies_2_title(), body: m.companies_2_body() },
		{ title: m.companies_3_title(), body: m.companies_3_body() }
	]}
>
	<CompanyBand />

	{#if data.contact}
		<section id="contact" aria-labelledby="contact-title">
			<div
				class="mx-auto grid max-w-7xl gap-10 px-4 py-16 sm:px-8 sm:py-20 lg:grid-cols-[1fr_1.5fr]"
			>
				<div class="flex flex-col gap-4">
					<h2 id="contact-title" class="text-4xl sm:text-5xl">{m.contact_title()}</h2>
					<p class="text-xl text-ink-soft">{m.contact_intro()}</p>
				</div>
				<Card padding="lg">
					<ContactForm data={data.form} />
				</Card>
			</div>
		</section>
	{/if}
</Landing>
