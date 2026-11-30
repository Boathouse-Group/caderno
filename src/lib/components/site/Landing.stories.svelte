<script module lang="ts">
	import type { Snippet } from 'svelte';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import GuideLinks from './GuideLinks.svelte';
	import Landing, { type LandingSection } from './Landing.svelte';

	const { Story } = preview.meta({
		component: Landing,
		args: { head: '', meta: '', title: '', lead: '', cta: { href: '/login', label: '' } },
		parameters: { layout: 'fullscreen' }
	});

	/** The projects page's sections, read at render time so they follow the language. */
	const sections = (count: 2 | 3): LandingSection[] =>
		[
			{ title: m.projects_1_title(), body: m.projects_1_body() },
			{ title: m.projects_2_title(), body: m.projects_2_body() },
			{
				title: m.projects_3_title(),
				body: m.projects_3_body(),
				link: { href: '/modelos/personal-project', label: m.projects_3_link() }
			}
		].slice(0, count);
</script>

{#snippet works()}
	<div class="flex flex-col gap-3">
		<p class="text-lg text-ink-soft">{m.site_works_with()}</p>
		<GuideLinks />
	</div>
{/snippet}

{#snippet page(
	args: { head: string; meta: string; title: string; lead: string | Snippet },
	count: 0 | 2 | 3,
	withHero = true
)}
	<Landing
		{...args}
		head={m.projects_head()}
		meta={m.projects_lead()}
		eyebrow={m.site_eyebrow_uses()}
		title={m.projects_title()}
		lead={m.projects_lead()}
		cta={{ href: '/login', label: m.site_cta_open() }}
		sections={count ? sections(count) : []}
		hero={withHero ? works : undefined}
	/>
{/snippet}

<Story name="Three sections">
	{#snippet template(args)}{@render page(args, 3)}{/snippet}
</Story>
<Story name="Two sections">
	{#snippet template(args)}{@render page(args, 2)}{/snippet}
</Story>
<Story name="Hero only">
	{#snippet template(args)}{@render page(args, 0, false)}{/snippet}
</Story>
<Story name="English" globals={{ locale: 'en' }}>
	{#snippet template(args)}{@render page(args, 3)}{/snippet}
</Story>
