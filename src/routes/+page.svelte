<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import Briefcase from '@lucide/svelte/icons/briefcase';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import CodeXml from '@lucide/svelte/icons/code-xml';
	import Download from '@lucide/svelte/icons/download';
	import Eye from '@lucide/svelte/icons/eye';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import FolderTree from '@lucide/svelte/icons/folder-tree';
	import HistoryIcon from '@lucide/svelte/icons/history';
	import House from '@lucide/svelte/icons/house';
	import Lock from '@lucide/svelte/icons/lock';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import Search from '@lucide/svelte/icons/search';
	import Share2 from '@lucide/svelte/icons/share-2';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Store from '@lucide/svelte/icons/store';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Users from '@lucide/svelte/icons/users';
	import WandSparkles from '@lucide/svelte/icons/wand-sparkles';
	import { m } from '#lib/paraglide/messages.js';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import Highlighted from '#lib/components/site/Highlighted.svelte';
	import HomeLine from '#lib/components/site/HomeLine.svelte';
	import { SITE_GUIDES, SOURCE_URL } from '#lib/components/site/links.ts';
	import {
		HOME_LONG_LINE,
		HOME_SHORT_LINE,
		HOME_STEPS_LINE,
		HOME_STEPS_ROW,
		HOME_STEPS_WINDOWS,
		HOME_WRITER_MARKS,
		MARK
	} from '#lib/brand.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const app = PUBLIC_APP_NAME;
	const start = $derived(data.user ? resolve('/(notebook)/notes') : resolve('/login'));

	type Icon = typeof BookOpen;

	interface Item {
		icon: Icon;
		title: string;
		body: string;
	}

	const places = $derived([
		{
			name: m.home_demo_graca(),
			points: [m.home_demo_graca_1(), m.home_demo_graca_2(), m.home_demo_graca_3()]
		},
		{ name: m.home_demo_alvalade(), points: [m.home_demo_alvalade_1(), m.home_demo_alvalade_2()] }
	]);

	const history = $derived([
		{ n: 3, writer: 'person', who: m.history_by_you(), what: m.home_point_v3.parts() },
		{ n: 2, writer: 'assistant', who: m.home_point_connection(), what: m.home_point_v2() },
		{ n: 1, writer: 'assistant', who: m.home_point_connection(), what: m.home_point_v1() }
	] as const);

	const examples = $derived([
		{
			id: 'work',
			icon: Briefcase,
			title: m.home_ex_work_title(),
			ask: m.home_ex_work_ask(),
			folder: m.home_ex_work_folder(),
			note: m.home_ex_work_note(),
			lines: [m.home_ex_work_1(), m.home_ex_work_2(), m.home_ex_work_3()]
		},
		{
			id: 'code',
			icon: CodeXml,
			title: m.home_ex_code_title(),
			ask: m.home_ex_code_ask(),
			folder: m.home_ex_code_folder(),
			note: m.home_ex_code_note(),
			lines: [m.home_ex_code_1(), m.home_ex_code_2(), m.home_ex_code_3()]
		},
		{
			id: 'home',
			icon: House,
			title: m.home_ex_home_title(),
			ask: m.home_ex_home_ask(),
			folder: m.home_ex_home_folder(),
			note: m.home_ex_home_note(),
			lines: [m.home_ex_home_1(), m.home_ex_home_2(), m.home_ex_home_3()]
		},
		{
			id: 'business',
			icon: Store,
			title: m.home_ex_business_title(),
			ask: m.home_ex_business_ask(),
			folder: m.home_ex_business_folder(),
			note: m.home_ex_business_note(),
			lines: [m.home_ex_business_1(), m.home_ex_business_2(), m.home_ex_business_3()]
		}
	]);

	/**
	 * The three steps on one line: each number in a navy ring (on sun, white, then sky), on top of
	 * the line that runs through them.
	 */
	const steps = $derived([
		{ n: 1, fill: 'bg-sun', title: m.home_step_1_title(), body: m.home_step_1_body() },
		{ n: 2, fill: 'bg-paper', title: m.home_step_2_title(), body: m.home_step_2_body() },
		{ n: 3, fill: 'bg-sky', title: m.home_step_3_title(), body: m.home_step_3_body() }
	]);

	/**
	 * From 768 px the circles sit a third of the row apart, at the start of each column. The line
	 * is placed so that the reference drawing's circle centres (half a circle right of 0, 373 and
	 * 746) land on theirs at any width: one third of the row is 373 units, and the drawing starts
	 * half a circle left of where that scale would put it.
	 */
	const pitch = HOME_STEPS_ROW.circles[1] - HOME_STEPS_ROW.circles[0];
	const radius = HOME_STEPS_ROW.circle / 2;
	const stepsLineBox = [
		`left: calc(${radius}px - 100% * ${radius} / ${3 * pitch})`,
		`width: calc(100% * ${HOME_STEPS_ROW.width} / ${3 * pitch})`,
		`height: ${HOME_STEPS_ROW.height}px`
	].join('; ');

	/** What the connector's tools let an assistant do (src/lib/server/mcp/server.ts). */
	const tools: Item[] = $derived([
		{ icon: BookOpen, title: m.home_tool_read_title(), body: m.home_tool_read_body() },
		{ icon: Search, title: m.home_tool_search_title(), body: m.home_tool_search_body() },
		{ icon: PenLine, title: m.home_tool_write_title(), body: m.home_tool_write_body() },
		{ icon: FolderTree, title: m.home_tool_edit_title(), body: m.home_tool_edit_body() },
		{ icon: WandSparkles, title: m.home_tool_skills_title(), body: m.home_tool_skills_body() },
		{ icon: HistoryIcon, title: m.home_tool_history_title(), body: m.home_tool_history_body() }
	]);

	const sees: Item[] = $derived([
		{
			icon: FolderTree,
			title: m.home_control_folders_title(),
			body: m.home_control_folders_body()
		},
		{
			icon: Eye,
			title: m.home_control_read_only_title(),
			body: m.home_control_read_only_body()
		},
		{
			icon: EyeOff,
			title: m.home_control_private_title(),
			body: m.home_control_private_body()
		},
		{
			icon: Lock,
			title: m.home_control_protected_title(),
			body: m.home_control_protected_body()
		}
	]);

	const keeps: Item[] = $derived([
		{
			icon: HistoryIcon,
			title: m.home_control_history_title(),
			body: m.home_control_history_body()
		},
		{ icon: Trash2, title: m.home_control_trash_title(), body: m.home_control_trash_body() },
		{ icon: Download, title: m.home_control_export_title(), body: m.home_control_export_body() }
	]);

	const planNames: Record<string, () => string> = {
		free: m.plan_name_free,
		personal: m.plan_name_personal
	};
	const planBodies: Record<string, () => string> = {
		free: m.home_plan_free,
		personal: m.home_plan_personal
	};

	/** The plans of the configuration, by name, with what sets each apart; never an amount. */
	const plans = $derived(
		data.plans
			? [
					...data.plans.ids.map((id) => ({
						id,
						name: planNames[id]?.() ?? id,
						body: planBodies[id]?.() ?? null,
						highlight: false
					})),
					// "You can try it free" only where a trial can be started.
					...(data.plans.teams
						? [
								{
									id: 'team',
									name: m.plan_name_team(),
									body: data.plans.teamTrial ? m.home_plan_team() : m.home_plan_team_no_trial(),
									highlight: true
								}
							]
						: []),
					{
						id: 'enterprise',
						name: m.pricing_enterprise_name(),
						body: m.home_plan_enterprise(),
						highlight: false
					}
				]
			: []
	);

	const faq = $derived([
		{ id: 'clients', q: m.home_faq_clients_q(), a: m.home_faq_clients_a(), link: null },
		{ id: 'private', q: m.home_faq_private_q(), a: m.home_faq_private_a({ app }), link: null },
		{ id: 'export', q: m.home_faq_export_q(), a: m.home_faq_export_a(), link: null },
		{
			id: 'self-hosted',
			q: m.home_faq_self_hosted_q(),
			a: m.home_faq_self_hosted_a(),
			link: { href: resolve('/self-hosted'), label: m.home_faq_self_hosted_link() }
		},
		{ id: 'limit', q: m.home_faq_limit_q(), a: m.home_faq_limit_a(), link: null },
		{ id: 'sees', q: m.home_faq_sees_q(), a: m.home_faq_sees_a(), link: null }
	]);
</script>

<svelte:head>
	<title>{PUBLIC_APP_NAME} · {m.home_title()}</title>
	<meta name="description" content={m.home_meta_description()} />
</svelte:head>

<!-- A call to action between sections: an optional sentence, then the way in. -->
{#snippet cta(text: string | null, more?: { href: string; label: string })}
	<div
		class="flex flex-col items-start gap-4 sm:flex-row sm:flex-wrap sm:items-center sm:gap-6"
		data-testid="home-cta"
	>
		{#if text}
			<p class="text-xl font-semibold text-balance">{text}</p>
		{/if}
		<div class="flex flex-wrap gap-3">
			<Button data-variant="primary">
				{#snippet render({ props })}
					<a {...props} type={undefined} href={start}>
						{m.site_cta_open()}
						<ArrowRight aria-hidden="true" class="size-4" />
					</a>
				{/snippet}
			</Button>
			{#if more}
				<Button data-variant="secondary">
					{#snippet render({ props })}
						<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers pass resolve() output or a fragment -->
						<a {...props} type={undefined} href={more.href}>{more.label}</a>
					{/snippet}
				</Button>
			{/if}
		</div>
	</div>
{/snippet}

{#snippet tile(Glyph: Icon)}
	<span
		aria-hidden="true"
		class="grid size-11 shrink-0 place-items-center rounded-control bg-selection text-navy"
	>
		<Glyph class="size-5" />
	</span>
{/snippet}

{#snippet itemList(items: Item[], columns: boolean)}
	<ul class={['grid gap-8', columns && 'sm:grid-cols-2']}>
		{#each items as item (item.title)}
			<li class="flex gap-4">
				{@render tile(item.icon)}
				<div class="flex flex-col gap-1">
					<h4 class="font-sans text-lg font-semibold">{item.title}</h4>
					<p class="text-base text-ink-soft">{item.body}</p>
				</div>
			</li>
		{/each}
	</ul>
{/snippet}

<!--
	1. Hero: the title with its marks, the lead and the way in on the left; on the right, the mini
	demo of the conversation and the note it leaves. On a phone the demo comes after the buttons.
	Its bottom matches the other sections'.
-->
<section aria-labelledby="home-title">
	<div
		class="mx-auto grid max-w-7xl items-center gap-10 px-4 pt-12 pb-16 sm:px-8 sm:pt-16 sm:pb-24 lg:grid-cols-2 lg:gap-12 xl:grid-cols-[1.1fr_1fr] xl:gap-16"
	>
		<div class="flex flex-col gap-6 sm:gap-7">
			<h1 id="home-title" class="text-[2.75rem] leading-[1.1] text-balance sm:text-6xl xl:text-7xl">
				<Highlighted text={m.home_title.parts()} />
			</h1>
			<p class="max-w-3xl text-xl leading-relaxed text-ink-soft sm:text-2xl lg:text-xl xl:text-2xl">
				{m.home_lead()}
			</p>
			<div class="flex flex-wrap gap-3" data-testid="home-cta">
				<Button data-variant="primary">
					{#snippet render({ props })}
						<a {...props} type={undefined} href={start}>
							{m.site_cta_open()}
							<ArrowRight aria-hidden="true" class="size-4" />
						</a>
					{/snippet}
				</Button>
				<Button data-variant="secondary">
					{#snippet render({ props })}
						<a {...props} type={undefined} href="#examples">{m.home_cta_examples()}</a>
					{/snippet}
				</Button>
			</div>
		</div>

		<!--
			The mini demo is real text, read in order: who speaks, what they say, then the note with
			its folder, title and contents. The icons are decoration.
		-->
		<div
			role="group"
			aria-label={m.home_demo_label()}
			class="flex flex-col gap-2"
			data-testid="home-demo"
		>
			<div
				class="flex flex-col gap-3 rounded-card border border-line bg-surface p-4 text-base shadow-card sm:p-5"
				data-testid="home-demo-chat"
			>
				<div class="flex flex-col items-end gap-1">
					<span class="text-sm font-semibold text-ink-muted">{m.home_demo_you()}</span>
					<p class="max-w-[90%] rounded-card rounded-br-sm bg-sky px-4 py-2.5 text-ink">
						{m.home_demo_user_message()}
					</p>
				</div>
				<div class="flex flex-col items-start gap-1">
					<span class="flex items-center gap-1.5 text-sm font-semibold text-ink-muted">
						<Sparkles aria-hidden="true" class="size-4 text-navy" />
						{m.home_demo_chat()}
					</span>
					<p class="max-w-[90%] rounded-card rounded-bl-sm border border-line bg-wash px-4 py-2.5">
						{m.home_demo_assistant_message()}
					</p>
				</div>
			</div>

			<!-- The line between the answer and the note: both of them write it. -->
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 sm:px-5">
				<HomeLine drawing={HOME_SHORT_LINE} class="h-10 w-47.5 shrink-0" />
				<p class="text-sm font-semibold text-ink-muted" data-testid="home-demo-line">
					{m.home_demo_line()}
				</p>
			</div>

			<div
				class="flex flex-col gap-2.5 rounded-card border border-line bg-paper p-4 text-base shadow-card sm:p-5"
				data-testid="home-demo-note"
			>
				<div class="flex flex-wrap items-center justify-between gap-2">
					<span class="flex items-center gap-1.5 text-sm font-semibold text-ink-muted">
						<NotebookPen aria-hidden="true" class="size-4 text-navy" />
						{m.home_demo_notebook()}
					</span>
					<Badge tone="sun">
						<Sparkles aria-hidden="true" class="size-4" />
						{m.home_demo_saved_by()}
					</Badge>
				</div>
				<ol class="flex flex-wrap items-center gap-1 text-sm text-ink-muted">
					<li>{m.home_demo_folder_1()}</li>
					<li class="flex items-center gap-1">
						<ChevronRight aria-hidden="true" class="size-4" />
						{m.home_demo_folder_2()}
					</li>
				</ol>
				<p class="font-note-title text-xl leading-tight font-semibold sm:text-2xl">
					{m.home_demo_note_title()}
				</p>
				<p><strong>{m.home_demo_decision_label()}</strong> {m.home_demo_decision()}</p>
				<div class="grid grid-cols-2 gap-2.5">
					{#each places as place (place.name)}
						<div class="rounded-control border border-line bg-surface px-3 py-2.5">
							<p class="font-note font-semibold">{place.name}</p>
							<ul class="mt-0.5 flex flex-col gap-0.5 text-sm">
								{#each place.points as point (point)}
									<li class="flex gap-2">
										<span
											aria-hidden="true"
											class="mt-2 size-1.5 shrink-0 rounded-full bg-ink-muted"
										></span>
										{point}
									</li>
								{/each}
							</ul>
						</div>
					{/each}
				</div>
				<p><strong>{m.home_demo_next_label()}</strong> {m.home_demo_next()}</p>
			</div>
		</div>
	</div>
</section>

<!-- 2. The assistants with a guide. -->
<section
	id="assistants"
	class="border-t border-line"
	aria-labelledby="assistants-title"
	data-testid="home-assistants"
>
	<div class="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-16 sm:px-8 sm:py-24">
		<div class="flex flex-col gap-3">
			<h2 id="assistants-title" class="text-3xl sm:text-4xl">
				<Highlighted text={m.home_clients_title.parts()} />
			</h2>
			<p class="max-w-2xl text-lg text-ink-soft">{m.home_clients_lead()}</p>
		</div>
		<ul class="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
			{#each SITE_GUIDES as guide (guide.client)}
				<li>
					<a
						href={resolve('/ligar/[client]', { client: guide.client })}
						title={m.site_guide_link({ client: guide.name })}
						class="flex h-full min-h-11 flex-col gap-2 rounded-card border border-line bg-surface p-5 shadow-card transition-colors hover:bg-wash"
					>
						<span class="font-display text-2xl font-semibold">{guide.name}</span>
						<span
							class="mt-auto inline-flex items-center gap-1 text-button font-semibold text-navy"
						>
							{m.home_clients_guide()}
							<ArrowRight aria-hidden="true" class="size-4" />
						</span>
					</a>
				</li>
			{/each}
		</ul>
		<p class="text-lg text-ink-soft">
			{m.home_clients_other()}
			<a
				href={resolve('/ajuda/conector')}
				class="font-semibold text-navy underline underline-offset-4"
			>
				{m.site_link_connector_docs()}
			</a>
		</p>
	</div>
</section>

<!-- 3. The point: one notebook that both of you read and edit. -->
<section class="border-t border-line" aria-labelledby="point-title">
	<div
		class="mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 sm:px-8 sm:py-24 lg:grid-cols-[1.1fr_1fr]"
	>
		<div class="flex flex-col gap-5">
			<h2 id="point-title" class="text-4xl text-balance sm:text-5xl">
				<Highlighted text={m.home_point_title.parts()} />
			</h2>
			<p class="max-w-2xl text-xl leading-relaxed text-ink-soft">{m.home_point_body_1()}</p>
			<p class="max-w-2xl text-xl leading-relaxed text-ink-soft">{m.home_point_body_2()}</p>
		</div>
		<Card as="div" class="flex flex-col gap-4" data-testid="home-point-history">
			<p class="flex items-center gap-3 text-lg font-semibold">
				{@render tile(HistoryIcon)}
				{m.home_point_history()}
			</p>
			<!--
				The versions share their columns through a subgrid: the writer's square, the version,
				then the writer's badge with the text under it. Every row has the same padding and a
				1 px top border; the latest one only changes colours, so nothing in it moves.
			-->
			<ol class="grid grid-cols-[auto_auto_minmax(0,1fr)] gap-x-4">
				{#each history as version (version.n)}
					<li
						class={[
							'col-span-3 grid grid-cols-subgrid items-center gap-y-1 border-t px-3 py-3',
							version.n === 3 ? 'rounded-control border-transparent bg-selection' : 'border-line'
						]}
						data-testid="home-version"
					>
						<!-- Who wrote it, in the line: the hand loop for the person, steps for the assistant. -->
						<span
							aria-hidden="true"
							class={[
								'col-start-1 row-span-2 row-start-1 grid size-11 place-items-center rounded-control',
								version.writer === 'person' ? 'bg-sun' : 'bg-sky'
							]}
							data-testid="home-writer"
							data-writer={version.writer}
						>
							<HomeLine drawing={HOME_WRITER_MARKS[version.writer]} on="fill" class="size-8" />
						</span>
						<span
							class="col-start-2 row-start-1 text-sm font-semibold text-ink-muted"
							data-testid="home-version-number"
						>
							{m.home_point_version({ n: version.n })}
						</span>
						<Badge
							tone={version.n === 3 ? 'navy' : 'outline'}
							class="col-start-3 row-start-1 justify-self-start"
							data-testid="home-version-who"
						>
							{version.who}
						</Badge>
						<span class="col-start-3 row-start-2" data-testid="home-version-what">
							<Highlighted text={version.what} />
						</span>
					</li>
				{/each}
			</ol>
		</Card>
	</div>
</section>

<!-- 4. Four examples, two per row from 768 px: the request and the note it leaves. -->
<section
	id="examples"
	class="border-t border-line"
	aria-labelledby="examples-title"
	data-testid="home-examples"
>
	<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-24">
		<div class="flex flex-col gap-4">
			<h2 id="examples-title" class="text-4xl text-balance sm:text-5xl">
				<Highlighted text={m.home_examples_title.parts()} />
			</h2>
			<p class="max-w-3xl text-xl leading-relaxed text-ink-soft">{m.home_examples_lead()}</p>
		</div>
		<ul class="grid gap-6 md:grid-cols-2">
			{#each examples as example (example.id)}
				<Card as="li" padding="sm" class="flex flex-col gap-4" data-testid="home-example">
					<h3 id="example-{example.id}" class="flex items-center gap-3 text-xl">
						{@render tile(example.icon)}
						{example.title}
					</h3>
					<div class="flex flex-col gap-1">
						<p class="text-sm font-semibold text-ink-muted">{m.home_examples_ask()}</p>
						<p class="rounded-card rounded-br-sm bg-sky px-4 py-3 text-base text-ink">
							{example.ask}
						</p>
					</div>
					<div class="flex flex-1 flex-col gap-1">
						<p class="text-sm font-semibold text-ink-muted">{m.home_examples_note()}</p>
						<div class="flex flex-1 flex-col gap-2 rounded-card border border-line bg-paper p-4">
							<p class="text-sm text-ink-muted">{example.folder}</p>
							<p class="font-note-title text-lg leading-tight font-semibold">{example.note}</p>
							<ul class="flex flex-col gap-1.5 text-base">
								{#each example.lines as line (line)}
									<li class="flex gap-2">
										<span
											aria-hidden="true"
											class="mt-2.5 size-1.5 shrink-0 rounded-full bg-ink-muted"
										></span>
										{line}
									</li>
								{/each}
							</ul>
						</div>
					</div>
				</Card>
			{/each}
		</ul>
		{@render cta(m.home_examples_cta())}
	</div>
</section>

<!--
	5. How it works, on one line. From 768 px the steps sit in three columns with no gap, so the
	circles are a third of the row apart, and one line runs behind them across the row; the
	circles have a fill and sit on top. Stacked on a phone, each number has its own window on the
	same line beside it.
-->
<section id="how" class="border-t border-line" aria-labelledby="steps-title">
	<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-24">
		<h2 id="steps-title" class="text-4xl text-balance sm:text-5xl">
			<Highlighted text={m.home_steps_title.parts()} />
		</h2>
		<div class="relative" data-testid="home-steps">
			<div class="absolute top-0 hidden md:block" style={stepsLineBox}>
				<HomeLine drawing={HOME_STEPS_LINE} stretch class="size-full" />
			</div>
			<ol class="grid gap-10 md:grid-cols-3 md:gap-x-0">
				{#each steps as step, i (step.n)}
					<li class="flex min-w-0 flex-col gap-4 md:pr-6" data-testid="home-step">
						<div class="flex h-15 items-center gap-3">
							<span
								aria-hidden="true"
								class={[
									'relative grid size-13 shrink-0 place-items-center rounded-full border-2 border-navy font-display text-2xl font-semibold text-ink',
									step.fill
								]}
								data-testid="home-step-number"
							>
								{step.n}
							</span>
							<HomeLine
								drawing={HOME_STEPS_WINDOWS[i]}
								stretch
								clip
								class="h-15 min-w-0 flex-1 md:hidden"
							/>
						</div>
						<h3 class="text-2xl">{step.title}</h3>
						<p class="text-lg text-ink-soft">{step.body}</p>
					</li>
				{/each}
			</ol>
		</div>
	</div>
</section>

<!-- 6. What the assistant does in the notebook. -->
<section class="border-t border-line" aria-labelledby="tools-title" data-testid="home-tools">
	<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-24">
		<div class="flex flex-col gap-4">
			<h2 id="tools-title" class="text-4xl text-balance sm:text-5xl">{m.home_tools_title()}</h2>
			<p class="max-w-2xl text-xl text-ink-soft">{m.home_tools_lead()}</p>
		</div>
		<ul class="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
			{#each tools as tool (tool.title)}
				<Card as="li" padding="sm" class="flex flex-col gap-3">
					{@render tile(tool.icon)}
					<h3 class="text-xl">{tool.title}</h3>
					<p class="text-base text-ink-soft">{tool.body}</p>
				</Card>
			{/each}
		</ul>
	</div>
</section>

<!-- 7. Control and privacy. -->
<section
	id="control"
	class="border-t border-line"
	aria-labelledby="control-title"
	data-testid="home-control"
>
	<div class="mx-auto flex max-w-7xl flex-col gap-12 px-4 py-16 sm:px-8 sm:py-24">
		<div class="flex flex-col gap-4">
			<h2 id="control-title" class="text-4xl text-balance sm:text-5xl">
				<Highlighted text={m.home_control_title.parts()} />
			</h2>
			<p class="max-w-3xl text-xl leading-relaxed text-ink-soft">{m.home_control_lead()}</p>
		</div>
		<div class="grid gap-12 lg:grid-cols-[1.4fr_1fr]">
			<div class="flex flex-col gap-6">
				<h3 class="text-2xl">{m.home_control_sees()}</h3>
				{@render itemList(sees, true)}
			</div>
			<div class="flex flex-col gap-6">
				<h3 class="text-2xl">{m.home_control_keep()}</h3>
				{@render itemList(keeps, false)}
			</div>
		</div>
		{@render cta(m.home_control_cta())}
	</div>
</section>

<!-- 8. Sharing and teams. -->
<section class="border-t border-line" aria-labelledby="share-title" data-testid="home-sharing">
	<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-24">
		<h2 id="share-title" class="text-4xl text-balance sm:text-5xl">{m.home_share_title()}</h2>
		<div class="grid gap-6 md:grid-cols-2">
			<Card as="article" class="flex flex-col gap-4" aria-labelledby="share-folder-title">
				{@render tile(Share2)}
				<h3 id="share-folder-title" class="text-2xl">{m.home_share_folder_title()}</h3>
				<p class="text-lg text-ink-soft">{m.home_share_folder_body()}</p>
				<p class="text-lg text-ink-soft">{m.home_share_folder_note()}</p>
			</Card>
			<Card as="article" class="flex flex-col gap-4" aria-labelledby="share-team-title">
				{@render tile(Users)}
				<h3 id="share-team-title" class="text-2xl">{m.home_share_team_title()}</h3>
				<p class="text-lg text-ink-soft">{m.home_share_team_body()}</p>
				<p class="text-lg text-ink-soft">{m.home_share_team_note()}</p>
				<a
					href={resolve('/equipas')}
					class="mt-auto inline-flex min-h-11 items-center gap-1 self-start font-semibold text-navy underline underline-offset-4"
				>
					{m.home_share_team_link()}
					<ArrowRight aria-hidden="true" class="size-5" />
				</a>
			</Card>
		</div>
	</div>
</section>

<!--
	9. Open source, the homepage's only dark band: the line edge to edge at its top (the hand
	white, the steps sky), white text, "Always." in a sun mark with ink text, a sky button with
	ink text, a white link and a white focus ring (a navy ring does not show on ink).
-->
<section
	class="bg-ink pt-10 text-paper [--focus-ring:2px_solid_var(--color-paper)] sm:pt-12"
	aria-labelledby="own-title"
	data-testid="home-open-source"
>
	<HomeLine drawing={HOME_LONG_LINE} stretch on="ink" class="h-16 w-full" />
	<div class="mx-auto flex max-w-7xl flex-col gap-6 px-4 pt-10 pb-16 sm:px-8 sm:pt-14 sm:pb-24">
		<h2 id="own-title" class="max-w-3xl text-4xl text-balance sm:text-5xl">
			<Highlighted text={m.home_own_title.parts()} />
		</h2>
		<p class="max-w-2xl text-xl leading-relaxed">{m.home_own_body()}</p>
		<div class="flex flex-wrap items-center gap-x-6 gap-y-3">
			<Button data-variant="primary">
				{#snippet render({ props })}
					<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- an external address -->
					<a {...props} type={undefined} href={SOURCE_URL}>{m.home_own_source()}</a>
				{/snippet}
			</Button>
			<a
				href={resolve('/self-hosted')}
				class="inline-flex min-h-11 items-center gap-1 text-paper underline underline-offset-4 hover:decoration-2"
			>
				{m.home_own_self_hosted()}
				<ArrowRight aria-hidden="true" class="size-4" />
			</a>
		</div>
	</div>
</section>

<!-- 10. Plans in short: names from the configuration, no amounts. -->
<section id="plans" aria-labelledby="plans-title" data-testid="home-plans">
	<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-24">
		<div class="flex flex-col gap-4">
			<h2 id="plans-title" class="text-4xl sm:text-5xl">{m.home_plans_title()}</h2>
			<p class="max-w-2xl text-xl text-ink-soft">
				{plans.length > 0 ? m.home_plans_lead() : m.home_plans_self_hosted()}
			</p>
		</div>
		{#if plans.length > 0}
			<ul class="grid gap-6 sm:grid-cols-2 xl:grid-cols-4">
				{#each plans as plan (plan.id)}
					<Card
						as="li"
						padding="sm"
						tone={plan.highlight ? 'navy' : 'surface'}
						class="flex flex-col gap-2"
						data-testid="home-plan"
					>
						<h3 class="text-2xl">{plan.name}</h3>
						{#if plan.body}
							<p class={['text-base', plan.highlight ? 'text-on-navy-soft' : 'text-ink-soft']}>
								{plan.body}
							</p>
						{/if}
					</Card>
				{/each}
			</ul>
			{@render cta(null, { href: resolve('/precos'), label: m.home_plans_link() })}
		{:else}
			{@render cta(null)}
		{/if}
	</div>
</section>

<!-- 11. Questions, answered without JavaScript. -->
<section id="faq" class="border-t border-line" aria-labelledby="faq-title" data-testid="home-faq">
	<div class="mx-auto flex max-w-7xl flex-col gap-8 px-4 py-16 sm:px-8 sm:py-24">
		<h2 id="faq-title" class="text-4xl sm:text-5xl">{m.home_faq_title()}</h2>
		<div class="flex max-w-4xl flex-col border-b border-line">
			{#each faq as item (item.id)}
				<details class="group border-t border-line" data-animated data-testid="home-faq-item">
					<summary
						class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-4 text-xl font-semibold [&::-webkit-details-marker]:hidden"
					>
						{item.q}
						<ChevronDown
							aria-hidden="true"
							class="size-5 shrink-0 text-navy transition-transform duration-(--page-transition-duration) ease-(--page-transition-ease) group-open:rotate-180"
						/>
					</summary>
					<div class="flex flex-col gap-2 pb-5">
						<p class="max-w-3xl text-lg text-ink-soft">{item.a}</p>
						{#if item.link}
							<p>
								<a
									href={item.link.href}
									class="font-semibold text-navy underline underline-offset-4"
								>
									{item.link.label}
								</a>
							</p>
						{/if}
					</div>
				</details>
			{/each}
		</div>
	</div>
</section>

<!--
	12. The last call to action, on the sky band, where a sky button would not show: navy. From
	768 px the logo's symbol, all in ink, sits to the right of the text.
-->
<section class="bg-sky text-ink" aria-labelledby="final-title" data-testid="home-final">
	<div
		class="mx-auto grid max-w-7xl items-center gap-10 px-4 py-20 sm:px-8 sm:py-28 md:grid-cols-[1fr_auto]"
	>
		<div class="flex flex-col gap-6">
			<h2 id="final-title" class="max-w-3xl text-4xl text-balance sm:text-5xl lg:text-6xl">
				<Highlighted text={m.home_final_title.parts()} />
			</h2>
			<p class="max-w-2xl text-xl leading-relaxed sm:text-2xl">{m.home_final_body()}</p>
			<div data-testid="home-cta">
				<Button data-variant="navy">
					{#snippet render({ props })}
						<a {...props} type={undefined} href={start}>
							{m.site_cta_open()}
							<ArrowRight aria-hidden="true" class="size-4" />
						</a>
					{/snippet}
				</Button>
			</div>
		</div>
		<!-- The symbol at its own proportions, as in the logo, cropped to its line. -->
		<svg
			aria-hidden="true"
			focusable="false"
			viewBox="4 28 92 46"
			fill="none"
			stroke-width={MARK.strokeWidth}
			stroke-linecap="round"
			stroke-linejoin="round"
			class="hidden h-24 w-48 md:block lg:h-32 lg:w-64"
			data-testid="home-final-mark"
		>
			<path d={MARK.hand} class="stroke-ink" />
			<path d={MARK.steps} class="stroke-ink" />
		</svg>
	</div>
</section>
