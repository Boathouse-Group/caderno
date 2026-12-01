<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import CopyField from '#lib/components/ui/CopyField.svelte';
	import type { GuideClient } from '#lib/onboarding/clients.ts';
	import type { Guide, GuideCreate, GuideStep } from '#lib/onboarding/guides.ts';

	/**
	 * One assistant's guide, the same on the public page and in the settings: its title, intro
	 * and check date, the assistant's own limits, then each section with its steps, command and
	 * fields.
	 */
	interface Props {
		guide: Guide;
		connectorUrl: string;
		/** The title's heading level: 1 on the guide's own page, 3 inside the settings. */
		level: 1 | 3;
		/** Shown after the notice, before the steps (the public page's video space). */
		media?: Snippet;
		/** Where the link to another guide goes; the public page by default. */
		guideHref?: (client: GuideClient) => string;
		/** In the settings, the forms that create a token or a client, linked from their steps. */
		createHref?: Record<GuideCreate, string>;
	}

	let {
		guide,
		connectorUrl,
		level,
		media,
		guideHref = (client) => resolve('/ligar/[client]', { client }),
		createHref
	}: Props = $props();

	/** The guide is the whole page, rather than a part of the settings. */
	const standalone = $derived(level === 1);

	const createLabel = (create: GuideCreate) =>
		create === 'token' ? m.guide_create_token() : m.guide_create_client();
</script>

{#snippet steps(list: GuideStep[], from = 0)}
	<ol class="flex flex-col gap-5" start={from + 1}>
		{#each list as step, i (i)}
			<li class="flex gap-4">
				<span
					aria-hidden="true"
					class="grid size-9 shrink-0 place-items-center rounded-control bg-sky font-semibold text-ink"
				>
					{from + i + 1}
				</span>
				<p class="pt-1 text-lg">
					{step.text}
					{#if step.create && createHref}
						<!-- eslint-disable svelte/no-navigation-without-resolve -- callers pass a fragment of their own page -->
						<a
							href={createHref[step.create]}
							class="font-semibold text-navy underline underline-offset-4"
							data-testid="guide-create-{step.create}"
						>
							{createLabel(step.create)}
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					{/if}
				</p>
			</li>
		{/each}
	</ol>
{/snippet}

{#snippet code(command: string)}
	<pre
		class="rounded-control border border-line bg-wash p-4 wrap-anywhere whitespace-pre-wrap text-ink"><code
			>{command}</code
		></pre>
{/snippet}

<svelte:element
	this={standalone ? 'header' : 'div'}
	class={['flex flex-col', standalone ? 'gap-4' : 'gap-2']}
>
	<svelte:element
		this={`h${level}`}
		class={standalone ? 'text-4xl text-balance sm:text-5xl' : 'text-2xl'}
		data-testid="guide-title"
	>
		{guide.title}
	</svelte:element>
	<p class={['text-ink-soft', standalone ? 'text-xl' : 'text-lg']}>{guide.intro}</p>
	{#if guide.checked}
		<p class="text-ink-muted" data-testid="guide-checked">{guide.checked}</p>
	{/if}
</svelte:element>

{#if guide.notice}
	<Alert kind="info" data-testid="guide-notice">{guide.notice}</Alert>
{/if}

{@render media?.()}

{#each guide.sections as section, i (i)}
	<Card padding="lg" class="flex flex-col gap-6" data-testid="guide-section">
		{#if section.title}
			<svelte:element this={`h${level + 1}`} class={standalone ? 'text-3xl' : 'text-xl'}>
				{section.title}
			</svelte:element>
		{/if}
		{#if section.intro}
			<p class="text-lg text-ink-soft">{section.intro}</p>
		{/if}
		{#if i === 0 && !guide.hideConnectorUrl}
			<CopyField value={connectorUrl} label={m.notes_connector_label()} class="max-w-field-long" />
		{/if}
		{#if section.steps.length}
			{@render steps(section.steps)}
		{/if}
		{#if section.command}
			{@render code(section.command)}
		{/if}
		{#each section.fields ?? [] as field (field.label)}
			<CopyField value={field.value} label={field.label} class="max-w-field-long" />
		{/each}
		{#if section.after}
			{@render steps(section.after, section.steps.length)}
		{/if}
		{#if i === 0}
			<p class="text-ink-muted">{m.guide_names_change()}</p>
		{/if}
	</Card>
{/each}

{#if guide.seeAlso}
	<p class="text-lg">
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- callers pass resolve() output -->
		<a href={guideHref(guide.seeAlso.client)} class="font-semibold underline underline-offset-4">
			{guide.seeAlso.text}
		</a>
	</p>
{/if}
