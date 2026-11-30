<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import Logo from '#lib/components/ui/Logo.svelte';
	import LocaleSwitch from '#lib/components/LocaleSwitch.svelte';
	import SourceLink from './SourceLink.svelte';
	import { SITE_GUIDES, SOURCE_URL } from './links';

	interface Props {
		/**
		 * `full` on the public site: the brand, the tagline, every link and the language switch.
		 * `short` inside the app: the brand, the tagline, the legal links and the language switch
		 * (see public-routes.ts). Without `hosted`, neither has the legal links.
		 */
		variant?: 'full' | 'short';
		/**
		 * The name huge under the full footer's links, cut by the bottom of the page: only the
		 * homepage asks for it.
		 */
		word?: boolean;
		/**
		 * Whether this install is the hosted service, the only one with the privacy policy, the
		 * terms and the comparison page.
		 */
		hosted?: boolean;
	}

	let { variant = 'full', word = false, hosted = true }: Props = $props();

	interface FooterLink {
		href: string;
		label: string;
		external?: boolean;
		/** Drawn by SourceLink: the mark of the repository's host beside the label. */
		source?: boolean;
	}

	const legalLinks = $derived<FooterLink[]>(
		hosted
			? [
					{ href: resolve('/privacidade'), label: m.site_link_privacy() },
					{ href: resolve('/termos'), label: m.site_link_terms() }
				]
			: []
	);

	const columns = $derived<{ title: string; links: FooterLink[] }[]>([
		{
			title: m.site_footer_product(),
			links: [
				{ href: resolve('/precos'), label: m.site_link_pricing() },
				...(hosted ? [{ href: resolve('/comparar'), label: m.site_link_compare() }] : []),
				{ href: resolve('/self-hosted'), label: m.site_link_self_hosted() },
				{ href: resolve('/migrar'), label: m.site_link_migrate() },
				{ href: SOURCE_URL, label: m.site_link_source(), external: true, source: true }
			]
		},
		{
			title: m.site_footer_uses(),
			links: [
				{ href: resolve('/usos/projetos'), label: m.site_link_projects() },
				{ href: resolve('/usos/trabalho'), label: m.site_link_work() },
				{ href: resolve('/equipas'), label: m.site_link_teams() },
				{ href: resolve('/consultores'), label: m.site_link_consultants() },
				{ href: resolve('/empresas'), label: m.site_link_companies() }
			]
		},
		{
			title: m.site_footer_connect(),
			links: [
				...SITE_GUIDES.map((g) => ({
					href: resolve('/ligar/[client]', { client: g.client }),
					label: g.name
				})),
				{ href: resolve('/ajuda/conector'), label: m.site_link_connector_docs() }
			]
		},
		...(hosted ? [{ title: m.site_footer_legal(), links: legalLinks }] : [])
	]);
</script>

{#if variant === 'short'}
	<footer class="border-t border-line bg-paper print:hidden" data-testid="site-footer-short">
		<div
			class="mx-auto flex max-w-7xl flex-col items-start gap-x-8 gap-y-3 px-4 py-6 sm:flex-row sm:flex-wrap sm:items-center sm:px-8"
		>
			<Logo size="sm" />
			<p class="text-lg text-ink-soft sm:flex-1" data-testid="site-footer-tagline">
				{m.site_footer_tagline()}
			</p>
			{#if hosted}
				<nav aria-label={m.site_footer_legal()}>
					<ul class="flex gap-6">
						{#each legalLinks as link (link.href)}
							<li>
								<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() above -->
								<a
									href={link.href}
									class="inline-flex min-h-11 items-center text-lg underline-offset-4 hover:underline"
								>
									{link.label}
								</a>
								<!-- eslint-enable svelte/no-navigation-without-resolve -->
							</li>
						{/each}
					</ul>
				</nav>
			{/if}
			<SourceLink url={SOURCE_URL} class="-ml-2.5 sm:ml-0" />
			<LocaleSwitch />
		</div>
	</footer>
{:else}
	<footer class="border-t border-line bg-paper print:hidden">
		<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-12 sm:px-8 sm:py-16">
			<nav aria-label={m.site_footer_nav({ app: PUBLIC_APP_NAME })}>
				<div class={['grid grid-cols-2 gap-8', hosted ? 'md:grid-cols-4' : 'md:grid-cols-3']}>
					{#each columns as column (column.title)}
						<div class="flex flex-col gap-3">
							<h2 class="font-sans text-base font-bold tracking-wide text-ink-muted uppercase">
								{column.title}
							</h2>
							<ul class="flex flex-col">
								{#each column.links as link (link.href)}
									<li>
										{#if link.source}
											<SourceLink url={link.href} text />
										{:else}
											<!-- eslint-disable svelte/no-navigation-without-resolve -- internal links are built with resolve() above -->
											<a
												href={link.href}
												rel={link.external ? 'noopener' : undefined}
												class="inline-flex min-h-11 items-center text-lg underline-offset-4 hover:underline"
											>
												{link.label}
											</a>
											<!-- eslint-enable svelte/no-navigation-without-resolve -->
										{/if}
									</li>
								{/each}
							</ul>
						</div>
					{/each}
				</div>
			</nav>
			<div
				class="flex flex-col items-start gap-x-8 gap-y-3 border-t border-line pt-8 sm:flex-row sm:flex-wrap sm:items-center"
			>
				<Logo size="sm" />
				<p class="text-lg text-ink-soft sm:flex-1" data-testid="site-footer-tagline">
					{m.site_footer_tagline()}
				</p>
				<LocaleSwitch />
			</div>
		</div>
		{#if word}
			<!--
				Decoration: the name in Fraunces, in the selection colour, as large as the width allows
				and cut at the bottom. It is drawn by CSS generated content, so it is no text on the
				page, and it is hidden from screen readers.
			-->
			<div
				aria-hidden="true"
				class="pointer-events-none mx-auto h-[0.68em] max-w-7xl overflow-hidden px-4 text-[min(20vw,17rem)] leading-none select-none sm:px-8"
				data-testid="site-footer-word"
			>
				<span
					class="block font-display font-semibold tracking-tight whitespace-nowrap text-selection before:content-[attr(data-word)]"
					data-word={PUBLIC_APP_NAME}
				></span>
			</div>
		{/if}
	</footer>
{/if}
