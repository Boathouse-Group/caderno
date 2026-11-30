<script module lang="ts">
	export interface LandingLink {
		/** A value from `resolve()`, a fragment or an external URL. */
		href: string;
		label: string;
	}

	export interface LandingSection {
		title: string;
		body: string;
		link?: LandingLink;
	}
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';

	interface Props {
		/** Short page name for the browser tab. */
		head: string;
		meta: string;
		eyebrow?: string;
		title: string;
		/** The text under the title, or a snippet for a lead with a link in it. */
		lead: string | Snippet;
		cta: LandingLink;
		sections?: LandingSection[];
		/** Extra content under the lead, inside the hero. */
		hero?: Snippet;
		/** Content after the sections. */
		children?: Snippet;
	}

	let { head, meta, eyebrow, title, lead, cta, sections = [], hero, children }: Props = $props();
</script>

<svelte:head>
	<title>{head} · {PUBLIC_APP_NAME}</title>
	<meta name="description" content={meta} />
</svelte:head>

<section>
	<div class="mx-auto flex max-w-7xl flex-col gap-8 px-4 pt-16 pb-16 sm:px-8 sm:pt-24">
		{#if eyebrow}
			<p class="text-lg font-semibold tracking-wide text-ink-muted uppercase">{eyebrow}</p>
		{/if}
		<h1 class="max-w-4xl text-5xl leading-[1.05] text-balance sm:text-6xl">{title}</h1>
		<p class="max-w-2xl text-xl leading-relaxed text-ink-soft sm:text-2xl">
			{#if typeof lead === 'string'}{lead}{:else}{@render lead()}{/if}
		</p>
		{@render hero?.()}
		<div>
			<Button data-variant="primary">
				{#snippet render({ props })}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers pass resolve() output -->
					<a {...props} type={undefined} href={cta.href}>
						{cta.label}
						<ArrowRight aria-hidden="true" class="size-4" />
					</a>
				{/snippet}
			</Button>
		</div>
	</div>
</section>

{#if sections.length > 0}
	<section class="border-t border-line bg-surface">
		<div
			class={[
				'mx-auto grid max-w-7xl gap-8 px-4 py-16 sm:px-8 sm:py-20',
				sections.length % 2 === 0 ? 'md:grid-cols-2' : 'md:grid-cols-3'
			]}
		>
			{#each sections as section (section.title)}
				<Card as="article" class="flex flex-col gap-4">
					<h2 class="text-2xl sm:text-3xl">{section.title}</h2>
					<p class="text-lg text-ink-soft">{section.body}</p>
					{#if section.link}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- callers pass resolve() output -->
						<a
							href={section.link.href}
							class="mt-auto inline-flex min-h-11 items-center gap-1 self-start font-semibold text-navy underline underline-offset-4"
						>
							{section.link.label}
							<ArrowRight aria-hidden="true" class="size-5" />
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
				</Card>
			{/each}
		</div>
	</section>
{/if}

{@render children?.()}
