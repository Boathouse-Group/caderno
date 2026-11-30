<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, type MessagePart } from '#lib/paraglide/runtime.js';
	import Card from '#lib/components/ui/Card.svelte';
	import Landing from '#lib/components/site/Landing.svelte';
	import {
		COMPARED,
		COMPARISON_CHECKED,
		PRODUCT_NAMES,
		SOURCES,
		sourceAnchor,
		type Compared
	} from '#lib/components/site/comparison.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const app = PUBLIC_APP_NAME;

	interface Cell {
		text: string;
		/** Footnote ids, each a marker after the text. */
		cites: string[];
	}

	interface Row {
		label: string;
		cells: Record<Compared, Cell>;
	}

	interface Topic {
		id: string;
		title: string;
		lead: string;
		rows: Row[];
	}

	const productName = (product: Compared) => (product === 'app' ? app : PRODUCT_NAMES[product]);

	const date = $derived(
		new Intl.DateTimeFormat(getLocale() === 'en' ? 'en-GB' : 'pt-PT', {
			day: 'numeric',
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date(COMPARISON_CHECKED))
	);

	/** The lead's text in runs, the words inside `{#link}` marked to become the link. */
	function linkRuns(parts: MessagePart[]): { text: string; link: boolean }[] {
		const runs: { text: string; link: boolean }[] = [];
		let inLink = false;
		for (const part of parts) {
			if (part.type === 'markup-start' && part.name === 'link') inLink = true;
			else if (part.type === 'markup-end' && part.name === 'link') inLink = false;
			else if (part.type === 'text') runs.push({ text: part.value, link: inLink });
		}
		return runs;
	}

	const leadRuns = $derived(linkRuns(m.compare_lead.parts({ date })));

	const topics = $derived<Topic[]>([
		{
			id: 'ai',
			title: m.compare_ai_title(),
			lead: m.compare_ai_lead(),
			rows: [
				{
					label: m.compare_ai_connector_label(),
					cells: {
						app: { text: m.compare_ai_connector_app(), cites: ['C1'] },
						notion: { text: m.compare_ai_connector_notion(), cites: ['N1'] },
						onenote: { text: m.compare_ai_connector_onenote(), cites: ['M1'] },
						obsidian: { text: m.compare_ai_connector_obsidian(), cites: ['O1', 'O2'] }
					}
				},
				{
					label: m.compare_ai_signin_label(),
					cells: {
						app: { text: m.compare_ai_signin_app(), cites: ['C2'] },
						notion: { text: m.compare_ai_signin_notion(), cites: ['N1', 'N12'] },
						onenote: { text: m.compare_ai_signin_onenote(), cites: ['M3'] },
						obsidian: { text: m.compare_ai_signin_obsidian(), cites: ['O2'] }
					}
				},
				{
					label: m.compare_ai_actions_label(),
					cells: {
						app: { text: m.compare_ai_actions_app(), cites: ['C1'] },
						notion: { text: m.compare_ai_actions_notion(), cites: ['N2', 'N11'] },
						onenote: { text: m.compare_ai_actions_onenote(), cites: ['M4'] },
						obsidian: { text: m.compare_ai_actions_obsidian(), cites: ['O1', 'O2'] }
					}
				}
			]
		},
		{
			id: 'same',
			title: m.compare_same_title(),
			lead: m.compare_same_lead(),
			rows: [
				{
					label: m.compare_same_versions_label(),
					cells: {
						app: { text: m.compare_same_versions_app(), cites: ['C3'] },
						notion: { text: m.compare_same_versions_notion(), cites: ['N3', 'N4'] },
						onenote: { text: m.compare_same_versions_onenote(), cites: ['M5', 'M6', 'M7'] },
						obsidian: { text: m.compare_same_versions_obsidian(), cites: ['O3', 'O4', 'O7'] }
					}
				},
				{
					label: m.compare_same_access_label(),
					cells: {
						app: { text: m.compare_same_access_app(), cites: ['C4'] },
						notion: { text: m.compare_same_access_notion(), cites: ['N4', 'N5'] },
						onenote: { text: m.compare_same_access_onenote(), cites: ['M4'] },
						obsidian: { text: m.compare_same_access_obsidian(), cites: ['O5'] }
					}
				},
				{
					label: m.compare_same_private_label(),
					cells: {
						app: { text: m.compare_same_private_app(), cites: ['C5'] },
						notion: { text: m.compare_same_private_notion(), cites: ['N2', 'N6', 'N7'] },
						onenote: { text: m.compare_same_private_onenote(), cites: ['M8'] },
						obsidian: { text: m.compare_same_private_obsidian(), cites: [] }
					}
				},
				{
					label: m.compare_same_protected_label(),
					cells: {
						app: { text: m.compare_same_protected_app(), cites: ['C5'] },
						notion: { text: m.compare_same_protected_notion(), cites: ['N8'] },
						onenote: { text: m.compare_same_protected_onenote(), cites: ['M9', 'M4'] },
						obsidian: { text: m.compare_same_protected_obsidian(), cites: [] }
					}
				}
			]
		},
		{
			id: 'skills',
			title: m.compare_skills_title(),
			lead: m.compare_skills_lead(),
			rows: [
				{
					label: m.compare_skills_included_label(),
					cells: {
						app: { text: m.compare_skills_included_app({ app }), cites: ['C6'] },
						notion: { text: m.compare_skills_included_notion(), cites: ['N10'] },
						onenote: { text: m.compare_skills_included_onenote(), cites: ['M10'] },
						obsidian: { text: m.compare_skills_included_obsidian(), cites: ['O6'] }
					}
				},
				{
					label: m.compare_skills_edit_label(),
					cells: {
						app: { text: m.compare_skills_edit_app(), cites: ['C6'] },
						notion: { text: m.compare_skills_edit_notion(), cites: ['N9'] },
						onenote: { text: m.compare_skills_edit_onenote(), cites: ['M10'] },
						obsidian: { text: m.compare_skills_edit_obsidian(), cites: ['O6'] }
					}
				}
			]
		}
	]);

	const start = $derived(data.user ? resolve('/(notebook)/notes') : resolve('/login'));
</script>

{#snippet lead()}
	{#each leadRuns as run, i (i)}{#if run.link}<a
				href="#sources"
				class="font-semibold text-navy underline underline-offset-4"
			>
				{run.text}
			</a>{:else}{run.text}{/if}{/each}
{/snippet}

<Landing
	head={m.compare_head()}
	meta={m.compare_meta({ app })}
	title={m.compare_title({ app })}
	{lead}
	cta={{ href: start, label: m.site_cta_open() }}
>
	{#each topics as topic (topic.id)}
		<section class="border-t border-line bg-surface" aria-labelledby="compare-{topic.id}">
			<div class="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-16 sm:px-8 sm:py-20">
				<div class="flex flex-col gap-3">
					<h2 id="compare-{topic.id}" class="text-3xl sm:text-4xl">{topic.title}</h2>
					<p class="max-w-2xl text-lg text-ink-soft">{topic.lead}</p>
				</div>
				<div class="flex flex-col gap-4">
					<!-- From 1024 px the cards read as the rows of a table under these names. -->
					<div
						class="hidden border border-transparent px-8 lg:grid lg:grid-cols-5 lg:gap-6"
						data-testid="compare-header"
					>
						<span><span class="sr-only">{m.compare_col_aspect()}</span></span>
						{#each COMPARED as product (product)}
							<span class="text-base font-bold tracking-wide text-ink-muted uppercase">
								{productName(product)}
							</span>
						{/each}
					</div>
					{#each topic.rows as row (row.label)}
						<Card
							as="article"
							class="flex flex-col gap-5 lg:grid lg:grid-cols-5 lg:gap-6"
							data-testid="compare-row"
						>
							<h3 class="text-xl sm:text-2xl">{row.label}</h3>
							<!-- The subgrid keeps the card's 24 px gap, or its columns drift from the header's. -->
							<dl class="flex flex-col gap-4 lg:col-span-4 lg:grid lg:grid-cols-subgrid lg:gap-6">
								{#each COMPARED as product (product)}
									{@const cell = row.cells[product]}
									<div class="flex flex-col gap-1">
										<dt class="text-base font-bold text-ink-muted lg:sr-only">
											{productName(product)}
										</dt>
										<dd class="text-lg lg:text-base">
											{cell.text}
											{#each cell.cites as id (id)}
												<a
													href="#{sourceAnchor(id)}"
													class="ml-1 align-super text-sm font-semibold text-navy underline underline-offset-2"
													data-testid="compare-marker"
												>
													<span aria-hidden="true">{id}</span><span class="sr-only">
														{m.compare_source_label({ id })}
													</span>
												</a>
											{/each}
										</dd>
									</div>
								{/each}
							</dl>
						</Card>
					{/each}
				</div>
			</div>
		</section>
	{/each}

	<section class="border-t border-line">
		<div class="mx-auto max-w-7xl px-4 py-12 sm:px-8 sm:py-16">
			<p class="max-w-3xl text-lg text-ink-soft">{m.compare_third_party()}</p>
		</div>
	</section>

	<section id="sources" class="border-t border-line bg-surface" aria-labelledby="sources-title">
		<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-20">
			<h2 id="sources-title" class="text-3xl sm:text-4xl">{m.compare_sources_title()}</h2>
			<div class="grid gap-10 md:grid-cols-2">
				{#each COMPARED as product (product)}
					<div class="flex flex-col gap-4">
						<h3 class="text-xl sm:text-2xl">{productName(product)}</h3>
						<ol class="flex flex-col gap-4" data-testid="compare-sources-{product}">
							{#each SOURCES[product] as source (source.id)}
								<li
									id={sourceAnchor(source.id)}
									class="-mx-2 flex gap-3 rounded-control px-2 py-1 target:bg-selection"
								>
									<span class="w-10 shrink-0 font-bold">{source.id}</span>
									<p class="flex min-w-0 flex-col gap-1 text-lg">
										{#each source.links as link (link.url)}
											<!-- eslint-disable svelte/no-navigation-without-resolve -- an external page -->
											<a
												href={link.url}
												rel="noopener"
												class={[
													'text-navy underline underline-offset-4',
													link.title === null && 'break-all'
												]}
											>
												{link.title ?? link.url}
											</a>
											<!-- eslint-enable svelte/no-navigation-without-resolve -->
										{/each}
										<span class="text-base text-ink-muted">{m.compare_sources_read({ date })}</span>
									</p>
								</li>
							{/each}
						</ol>
					</div>
				{/each}
			</div>
		</div>
	</section>
</Landing>
