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
		PRICE_SOURCES,
		PRODUCT_NAMES,
		SOURCE_GROUPS,
		SOURCES,
		sourceAnchor,
		type Compared,
		type Mark,
		type SourceGroup
	} from '#lib/components/site/comparison.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const app = PUBLIC_APP_NAME;

	interface Cell {
		text: string;
		/** Footnote ids, each a marker after the text. */
		cites: string[];
		/** How the product compares with the app on this row; the app's own cells have none. */
		mark?: Mark;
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

	type Prices = NonNullable<PageProps['data']['prices']>;
	type ShownPrice = Prices['app']['price'];

	const groupName = (group: SourceGroup) => (group === 'app' ? app : PRODUCT_NAMES[group]);

	const formatDate = (iso: string) =>
		new Intl.DateTimeFormat(getLocale() === 'en' ? 'en-GB' : 'pt-PT', {
			day: 'numeric',
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date(iso));

	const date = $derived(formatDate(COMPARISON_CHECKED));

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

	const markText = (mark: Mark) =>
		({
			same: m.compare_mark_same({ app }),
			partly: m.compare_mark_partly(),
			no: m.compare_mark_no()
		})[mark];

	const legend = $derived<{ mark: Mark; text: string }[]>([
		{ mark: 'same', text: m.compare_legend_same({ app }) },
		{ mark: 'partly', text: m.compare_legend_partly() },
		{ mark: 'no', text: m.compare_legend_no() }
	]);

	const topics = $derived<Topic[]>([
		{
			id: 'ai',
			title: m.compare_ai_title(),
			lead: m.compare_ai_lead(),
			rows: [
				{
					label: m.compare_ai_claude_label(),
					cells: {
						app: { text: m.compare_ai_claude_app(), cites: ['C7', 'A1', 'A2'] },
						notion: {
							text: m.compare_ai_claude_notion(),
							cites: ['N13', 'N14', 'A1'],
							mark: 'same'
						},
						onenote: { text: m.compare_ai_claude_onenote(), cites: ['M11'], mark: 'no' },
						obsidian: {
							text: m.compare_ai_claude_obsidian(),
							cites: ['O1', 'A3', 'A4'],
							mark: 'no'
						},
						basicmemory: {
							text: m.compare_ai_claude_basicmemory(),
							cites: ['B1', 'B2', 'B4', 'A1'],
							mark: 'partly'
						}
					}
				},
				{
					label: m.compare_ai_chatgpt_label(),
					cells: {
						app: { text: m.compare_ai_chatgpt_app(), cites: ['C9', 'G3'] },
						notion: { text: m.compare_ai_chatgpt_notion(), cites: ['N15', 'G2'], mark: 'same' },
						onenote: { text: m.compare_ai_chatgpt_onenote(), cites: ['M12'], mark: 'same' },
						obsidian: { text: m.compare_ai_chatgpt_obsidian(), cites: ['O1', 'G2'], mark: 'no' },
						basicmemory: {
							text: m.compare_ai_chatgpt_basicmemory(),
							cites: ['B3', 'G2'],
							mark: 'partly'
						}
					}
				},
				{
					label: m.compare_ai_actions_label(),
					cells: {
						app: { text: m.compare_ai_actions_app(), cites: ['C1'] },
						notion: {
							text: m.compare_ai_actions_notion(),
							cites: ['N13', 'N2', 'N11'],
							mark: 'same'
						},
						onenote: {
							text: m.compare_ai_actions_onenote(),
							cites: ['M12', 'M11'],
							mark: 'partly'
						},
						obsidian: {
							text: m.compare_ai_actions_obsidian(),
							cites: ['O1', 'O2'],
							mark: 'partly'
						},
						basicmemory: {
							text: m.compare_ai_actions_basicmemory(),
							cites: ['B5', 'B1'],
							mark: 'same'
						}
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
						notion: {
							text: m.compare_same_versions_notion(),
							cites: ['N3', 'N4'],
							mark: 'same'
						},
						onenote: {
							text: m.compare_same_versions_onenote(),
							cites: ['M5', 'M6'],
							mark: 'partly'
						},
						obsidian: {
							text: m.compare_same_versions_obsidian(),
							cites: ['O3', 'O4', 'O7'],
							mark: 'partly'
						},
						basicmemory: {
							text: m.compare_same_versions_basicmemory(),
							cites: ['B6', 'B7', 'B8'],
							mark: 'partly'
						}
					}
				},
				{
					label: m.compare_same_access_label(),
					cells: {
						app: { text: m.compare_same_access_app(), cites: ['C4'] },
						notion: { text: m.compare_same_access_notion(), cites: ['N2', 'N6'], mark: 'no' },
						onenote: { text: m.compare_same_access_onenote(), cites: ['M12'], mark: 'no' },
						obsidian: { text: m.compare_same_access_obsidian(), cites: ['O1'], mark: 'no' },
						basicmemory: {
							text: m.compare_same_access_basicmemory(),
							cites: ['B8', 'B9'],
							mark: 'no'
						}
					}
				},
				{
					label: m.compare_same_private_label(),
					cells: {
						app: { text: m.compare_same_private_app(), cites: ['C5'] },
						notion: { text: m.compare_same_private_notion(), cites: ['N2', 'N7'], mark: 'no' },
						onenote: { text: m.compare_same_private_onenote(), cites: ['M8'], mark: 'partly' },
						obsidian: { text: m.compare_same_private_obsidian(), cites: [], mark: 'no' },
						basicmemory: {
							text: m.compare_same_private_basicmemory(),
							cites: ['B10', 'B4'],
							mark: 'partly'
						}
					}
				},
				{
					label: m.compare_same_protected_label(),
					cells: {
						app: { text: m.compare_same_protected_app(), cites: ['C5'] },
						notion: { text: m.compare_same_protected_notion(), cites: ['N8'], mark: 'no' },
						onenote: {
							text: m.compare_same_protected_onenote(),
							cites: ['M9', 'M12'],
							mark: 'no'
						},
						obsidian: { text: m.compare_same_protected_obsidian(), cites: [], mark: 'no' },
						basicmemory: {
							text: m.compare_same_protected_basicmemory(),
							cites: ['B8', 'B9'],
							mark: 'no'
						}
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
						app: { text: m.compare_skills_included_app({ app }), cites: ['C6', 'C8'] },
						notion: {
							text: m.compare_skills_included_notion(),
							cites: ['N16', 'N18', 'N17'],
							mark: 'partly'
						},
						onenote: {
							text: m.compare_skills_included_onenote(),
							cites: ['M10', 'M11', 'M12'],
							mark: 'no'
						},
						obsidian: {
							text: m.compare_skills_included_obsidian(),
							cites: ['O1', 'A3', 'A4', 'G2'],
							mark: 'partly'
						},
						basicmemory: {
							text: m.compare_skills_included_basicmemory(),
							cites: ['B11', 'B12'],
							mark: 'partly'
						}
					}
				},
				{
					label: m.compare_skills_edit_label(),
					cells: {
						app: { text: m.compare_skills_edit_app(), cites: ['C6'] },
						notion: { text: m.compare_skills_edit_notion(), cites: ['N16'], mark: 'same' },
						onenote: { text: m.compare_skills_edit_onenote(), cites: ['M12'], mark: 'no' },
						obsidian: { text: m.compare_skills_edit_obsidian(), cites: ['O1', 'O6'], mark: 'no' },
						basicmemory: {
							text: m.compare_skills_edit_basicmemory(),
							cites: ['B11', 'B12'],
							mark: 'no'
						}
					}
				}
			]
		}
	]);

	const planName = (id: string) =>
		({ free: m.plan_name_free(), personal: m.plan_name_personal(), team: m.plan_name_team() })[
			id
		] ?? id;

	const yearText = (price: ShownPrice) =>
		price.year === null
			? m.compare_prices_year_none()
			: price.yearPerMonth
				? m.compare_prices_year_per_month({ amount: price.year, month: price.yearPerMonth })
				: m.compare_prices_year({ amount: price.year });

	const vatText = (price: ShownPrice) =>
		price.vatIncluded === null
			? m.compare_prices_vat_unstated()
			: price.vatIncluded
				? m.pricing_vat_included()
				: m.pricing_vat_excluded();

	/** The app's own VAT: nothing when its prices do not say, as on the pricing page. */
	const ownVatText = (price: ShownPrice) => (price.vatIncluded === null ? '' : vatText(price));

	/** The default plan's notes and the extra notes per accepted invitation, as /precos says. */
	function ownStorage(free: Prices['app']['free']): string {
		if (free.notes === null) return m.pricing_notes_unlimited();
		const notes = m.pricing_notes({ count: free.notes });
		return free.notesPerAcceptedInvite > 0 && free.notesMax !== null
			? `${notes}. ${m.pricing_notes_invites({ count: free.notesPerAcceptedInvite, max: free.notesMax })}`
			: notes;
	}

	/**
	 * Basic Memory's cells of the prices section: from its entry in the pricing file, or, when the
	 * file has none, one text saying its prices are not checked yet, with no source.
	 */
	type PriceRow = 'entry' | 'month' | 'year' | 'vat' | 'storage' | 'history' | 'ai';

	function basicMemoryCells(entry: Prices['basicmemory']): Record<PriceRow, Cell> {
		if (!entry) {
			const unchecked = (): Cell => ({ text: m.compare_prices_unchecked(), cites: [] });
			return {
				entry: unchecked(),
				month: unchecked(),
				year: unchecked(),
				vat: unchecked(),
				storage: unchecked(),
				history: unchecked(),
				ai: unchecked()
			};
		}
		return {
			entry: {
				text: m.compare_prices_entry_basicmemory({ plan: entry.plan }),
				cites: ['B13', 'B4']
			},
			month: { text: m.compare_prices_month({ amount: entry.price.month }), cites: ['B13'] },
			year: { text: yearText(entry.price), cites: ['B13'] },
			vat: { text: vatText(entry.price), cites: ['B13'] },
			storage: {
				text: m.compare_prices_storage_basicmemory({ count: entry.free.trialDays }),
				cites: ['B13', 'B4']
			},
			history: { text: m.compare_prices_history_basicmemory(), cites: ['B6', 'B14'] },
			ai: { text: m.compare_prices_ai_basicmemory(), cites: ['B2', 'B3'] }
		};
	}

	/** The rows of the prices section, in the order of the draft table; no marks. */
	function priceRows(prices: Prices): Row[] {
		const { app: own, notion, onenote, obsidian } = prices;
		const basicmemory = basicMemoryCells(prices.basicmemory);
		const paid = (
			row: 'month' | 'year' | 'vat',
			text: (price: ShownPrice) => string
		): Record<Compared, Cell> => ({
			app: { text: text(own.price), cites: [] },
			notion: { text: text(notion.price), cites: ['N18'] },
			onenote: { text: text(onenote.price), cites: ['M15'] },
			obsidian: { text: text(obsidian.price), cites: ['O7', 'O8'] },
			basicmemory: basicmemory[row]
		});
		return [
			{
				label: m.compare_prices_entry_label(),
				cells: {
					app: { text: planName(own.plan), cites: [] },
					notion: { text: notion.plan, cites: ['N18'] },
					onenote: {
						text: m.compare_prices_entry_onenote({ plan: onenote.plan }),
						cites: ['M15', 'M13']
					},
					obsidian: {
						text: obsidian.addOn
							? m.compare_prices_entry_obsidian({ plan: obsidian.plan })
							: obsidian.plan,
						cites: ['O7', 'O8']
					},
					basicmemory: basicmemory.entry
				}
			},
			{
				label: m.compare_prices_month_label(),
				cells: paid('month', (price) => m.compare_prices_month({ amount: price.month }))
			},
			{ label: m.compare_prices_year_label(), cells: paid('year', yearText) },
			{
				label: m.compare_prices_vat_label(),
				cells: { ...paid('vat', vatText), app: { text: ownVatText(own.price), cites: [] } }
			},
			{
				label: m.compare_prices_storage_label(),
				cells: {
					app: { text: ownStorage(own.free), cites: [] },
					notion: {
						text: m.compare_prices_storage_notion({
							blocks: notion.free.blocks,
							mb: notion.free.uploadMb
						}),
						cites: ['N19', 'N18']
					},
					onenote: {
						text: m.compare_prices_storage_onenote({ gb: onenote.free.storageGb }),
						cites: ['M14']
					},
					obsidian: { text: m.compare_prices_storage_obsidian(), cites: ['O7'] },
					basicmemory: basicmemory.storage
				}
			},
			{
				label: m.compare_prices_history_label(),
				cells: {
					app: {
						text:
							own.free.historyDays === null
								? m.pricing_history_all()
								: m.pricing_history({ count: own.free.historyDays }),
						cites: []
					},
					notion: {
						text: m.compare_prices_history_notion({ count: notion.free.historyDays }),
						cites: ['N18']
					},
					onenote: { text: m.compare_prices_history_onenote(), cites: ['M5'] },
					obsidian: {
						text: m.compare_prices_history_obsidian({ count: obsidian.free.historyDays }),
						cites: ['O4']
					},
					basicmemory: basicmemory.history
				}
			},
			{
				label: m.compare_prices_ai_label(),
				cells: {
					app: {
						text:
							own.free.assistants === null
								? m.pricing_assistants_unlimited()
								: m.pricing_assistants({ count: own.free.assistants }),
						cites: []
					},
					notion: { text: m.compare_prices_ai_notion(), cites: ['N13', 'N14', 'N15'] },
					onenote: { text: m.compare_prices_ai_onenote(), cites: ['M12', 'M11'] },
					obsidian: { text: m.compare_prices_ai_obsidian(), cites: ['O1', 'A3', 'A4'] },
					basicmemory: basicmemory.ai
				}
			}
		];
	}

	const pricesDate = $derived(formatDate(data.prices?.checkedOn ?? COMPARISON_CHECKED));

	const prices = $derived(
		data.prices
			? {
					lead: m.compare_prices_lead({ date: pricesDate }),
					rows: priceRows(data.prices)
				}
			: null
	);

	/** The sources list shows only what the page cites, so a hidden prices section drops its own. */
	const sourceGroups = $derived.by(() => {
		const cited = new Set(
			[...topics.flatMap((topic) => topic.rows), ...(prices?.rows ?? [])].flatMap((row) =>
				COMPARED.flatMap((product) => row.cells[product].cites)
			)
		);
		return SOURCE_GROUPS.map((group) => ({
			group,
			sources: SOURCES[group].filter((source) => cited.has(source.id))
		})).filter(({ sources }) => sources.length > 0);
	});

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

<!-- A tick, a short bar or a cross. The shape carries the meaning; the colour only adds to it. -->
{#snippet markIcon(mark: Mark)}
	<svg
		aria-hidden="true"
		viewBox="0 0 20 20"
		fill="none"
		stroke="currentColor"
		stroke-width="2.5"
		stroke-linecap="round"
		stroke-linejoin="round"
		class={[
			'inline-block size-5 shrink-0 align-[-0.25em]',
			mark === 'same' && 'text-mark-same',
			mark === 'partly' && 'text-mark-partly',
			mark === 'no' && 'text-mark-no'
		]}
		data-mark={mark}
	>
		{#if mark === 'same'}
			<path d="M4 10.5l4 4 8-9" />
		{:else if mark === 'partly'}
			<path d="M5 10h10" />
		{:else}
			<path d="M5 5l10 10M15 5L5 15" />
		{/if}
	</svg>
{/snippet}

{#snippet header()}
	<!-- From 1280 px the cards read as the rows of a table under these names. -->
	<div
		class="hidden border border-transparent px-8 xl:grid xl:grid-cols-6 xl:gap-6"
		data-testid="compare-header"
	>
		<span><span class="sr-only">{m.compare_col_aspect()}</span></span>
		{#each COMPARED as product (product)}
			<span class="text-base font-bold tracking-wide text-ink-muted uppercase">
				{groupName(product)}
			</span>
		{/each}
	</div>
{/snippet}

{#snippet rowCard(row: Row, testid: string)}
	<Card
		as="article"
		class="flex flex-col gap-5 xl:grid xl:grid-cols-6 xl:gap-6"
		data-testid={testid}
	>
		<h3 class="text-xl sm:text-2xl">{row.label}</h3>
		<!-- Two products a line from 1024 px; from 1280 px the subgrid keeps the card's 24 px gap,
		     or its columns drift from the header's. -->
		<dl
			class="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:gap-x-8 lg:gap-y-5 xl:col-span-5 xl:grid-cols-subgrid xl:gap-6"
		>
			{#each COMPARED as product (product)}
				{@const cell = row.cells[product]}
				<div class="flex flex-col gap-1">
					<dt class="text-base font-bold text-ink-muted xl:sr-only">
						{groupName(product)}
					</dt>
					<dd class="text-lg xl:text-base">
						{#if cell.mark}
							<span data-testid="compare-mark">
								{@render markIcon(cell.mark)}<span class="sr-only">{markText(cell.mark)}</span>
							</span>
						{/if}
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
{/snippet}

<Landing
	head={m.compare_head()}
	meta={m.compare_meta({ app })}
	title={m.compare_title({ app })}
	{lead}
	cta={{ href: start, label: m.site_cta_open() }}
>
	{#each topics as topic, index (topic.id)}
		<section class="border-t border-line bg-surface" aria-labelledby="compare-{topic.id}">
			<div class="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-16 sm:px-8 sm:py-20">
				<div class="flex flex-col gap-3">
					<h2 id="compare-{topic.id}" class="text-3xl sm:text-4xl">{topic.title}</h2>
					<p class="max-w-2xl text-lg text-ink-soft">{topic.lead}</p>
				</div>
				{#if index === 0}
					<ul class="flex max-w-3xl flex-col gap-2 text-lg" data-testid="compare-legend">
						{#each legend as item (item.mark)}
							<li class="flex gap-3">
								<span class="mt-0.5 flex">{@render markIcon(item.mark)}</span>
								{item.text}
							</li>
						{/each}
					</ul>
				{/if}
				<div class="flex flex-col gap-4">
					{@render header()}
					{#each topic.rows as row (row.label)}
						{@render rowCard(row, 'compare-row')}
					{/each}
				</div>
			</div>
		</section>
	{/each}

	{#if prices}
		<section
			class="border-t border-line bg-surface"
			aria-labelledby="compare-prices"
			data-testid="compare-prices"
		>
			<div class="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-16 sm:px-8 sm:py-20">
				<div class="flex flex-col gap-3">
					<h2 id="compare-prices" class="text-3xl sm:text-4xl">{m.compare_prices_title()}</h2>
					<p class="max-w-2xl text-lg text-ink-soft">{prices.lead}</p>
				</div>
				<div class="flex flex-col gap-4">
					{@render header()}
					{#each prices.rows as row (row.label)}
						{@render rowCard(row, 'compare-price-row')}
					{/each}
				</div>
			</div>
		</section>
	{/if}

	<section class="border-t border-line">
		<div class="mx-auto max-w-7xl px-4 py-12 sm:px-8 sm:py-16">
			<p class="max-w-3xl text-lg text-ink-soft">{m.compare_third_party()}</p>
		</div>
	</section>

	<section id="sources" class="border-t border-line bg-surface" aria-labelledby="sources-title">
		<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-20">
			<h2 id="sources-title" class="text-3xl sm:text-4xl">{m.compare_sources_title()}</h2>
			<div class="grid gap-10 md:grid-cols-2">
				{#each sourceGroups as { group, sources } (group)}
					<div class="flex flex-col gap-4">
						<h3 class="text-xl sm:text-2xl">{groupName(group)}</h3>
						<ol class="flex flex-col gap-4" data-testid="compare-sources-{group}">
							{#each sources as source (source.id)}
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
												{typeof link.title === 'function' ? link.title() : (link.title ?? link.url)}
											</a>
											<!-- eslint-enable svelte/no-navigation-without-resolve -->
										{/each}
										<span class="text-base text-ink-muted">
											{m.compare_sources_read({
												date: prices && PRICE_SOURCES.has(source.id) ? pricesDate : date
											})}
										</span>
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
