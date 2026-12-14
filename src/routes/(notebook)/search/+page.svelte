<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Search from '@lucide/svelte/icons/search';
	import { m } from '#lib/paraglide/messages.js';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { folderOf, noteName } from '#lib/notes/tree.ts';
	import FolderPath from '#lib/components/notes/FolderPath.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import { Input } from '@ui-sdk/svelte/input';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// A string changes only with a new search, so a refresh of the page data keeps the typed text.
	const searched = $derived(data.q);
	let query = $derived(searched);
	/** Whose each folder is, by its path: the path of a result in a shared folder has its icon. */
	const kinds = $derived(new Map(data.folders.map((f) => [f.path, f.shared?.kind])));
</script>

<svelte:head>
	<title>{data.q ? `${data.q} · ` : ''}{m.search_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-8">
	<h1 class="text-4xl sm:text-5xl">{m.search_title()}</h1>
	<form method="GET" role="search" class="flex flex-wrap gap-3" data-sveltekit-keepfocus>
		<div class="min-w-0 flex-1">
			<Input
				type="search"
				name="q"
				aria-label={m.search_label()}
				placeholder={m.search_placeholder()}
				bind:value={query}
				data-testid="search-input"
			/>
		</div>
		<Button data-variant="primary" type="submit">
			<Search aria-hidden="true" class="size-5" />
			{m.search_submit()}
		</Button>
	</form>

	<!-- Stays on the page between searches, so each new result count is read out. -->
	<p role="status" class={['text-lg text-ink-muted', !data.hits?.length && 'sr-only']}>
		{#if data.hits}
			{data.hits.length > 0
				? m.search_count({ count: data.hits.length })
				: m.search_none({ q: data.q })}
		{/if}
	</p>

	{#if data.hits}
		{#if data.hits.length === 0}
			<EmptyState title={m.search_none({ q: data.q })} description={m.search_none_hint()} />
		{:else}
			<ul class="flex flex-col gap-4" data-testid="search-results">
				{#each data.hits as hit (hit.path)}
					<li>
						<a
							href={resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(hit.path) })}
							class="flex flex-col gap-2 rounded-control border border-line bg-surface p-5 hover:bg-wash sm:p-6"
						>
							<span class="text-xl font-semibold wrap-anywhere">{noteName(hit.path)}</span>
							{#if hit.description}
								<span class="text-lg wrap-anywhere text-ink-muted" data-testid="search-description">
									{hit.description}
								</span>
							{/if}
							<span class="wrap-anywhere text-ink-muted" data-testid="search-path">
								<FolderPath path={hit.path} kind={kinds.get(folderOf(hit.path))} />
							</span>
							<p class="text-lg wrap-anywhere text-ink-soft">
								{#each hit.parts as part, i (i)}{#if part.match}<mark
											class="rounded-check bg-sky px-0.5 text-ink"
										>
											{part.text}
										</mark>{:else}{part.text}{/if}{/each}
							</p>
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	{/if}
</div>
