<script lang="ts">
	import { resolve } from '$app/paths';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import { formatDateTime, formatShortDateTime } from '#lib/format.ts';
	import { folderOf, noteName } from '#lib/notes/tree.ts';
	import { enhance } from '$app/forms';
	import { onMount } from 'svelte';
	import { replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import Alert from '#lib/components/ui/Alert.svelte';
	import OnboardingSteps from '#lib/components/onboarding/OnboardingSteps.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import FavouriteStar from '#lib/components/notes/FavouriteStar.svelte';
	import NoteIcon from '#lib/components/notes/NoteIcon.svelte';
	import SharedFolderIcon from '#lib/components/notes/SharedFolderIcon.svelte';
	import { readablePath } from '#lib/notes/mount-path.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** Whose each folder is, by its path: a card marks a note of a shared folder. */
	const kinds = $derived(new Map(data.folders.map((f) => [f.path, f.shared?.kind])));

	/** What the redirect after a delete reported: the note or folder, and whose bin it went to. */
	let removed = $state<{
		kind: 'note' | 'folder';
		name: string;
		count: number;
		bin: string;
	} | null>(null);

	onMount(() => {
		// One-off signals from the redirect after a delete; the address drops them.
		const params = page.url.searchParams;
		const note = params.get('deleted');
		const folder = params.get('deletedFolder');
		if (note === null && folder === null) return;
		removed = {
			kind: note !== null ? 'note' : 'folder',
			name: note ?? folder ?? '',
			count: Number(params.get('count')) || 0,
			bin: params.get('bin') ?? 'own'
		};
		void replaceState(resolve('/(notebook)/notes'), page.state);
	});

	// The three steps are for an empty notebook, until the assistant's first note is opened. A
	// note other than that one (written here, imported, from a template or a share) hides them;
	// the Demo folder's notes do not.
	const showSteps = $derived(
		!data.onboarding.activated &&
			data.onboarding.notes.every((path) => path === data.onboarding.firstNote)
	);

	const binText = (bin: string) =>
		bin === 'team'
			? m.notes_deleted_bin_team()
			: bin === 'share'
				? m.notes_deleted_bin_share()
				: '';
</script>

<svelte:head>
	<title>{m.notes_page_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-10">
	<!-- The page shows no title and starts at Favourites; screen readers still get its heading. -->
	<h1 class="sr-only">{m.notes_title()}</h1>

	{#if data.pendingShares > 0}
		<Alert kind="info" data-testid="pending-shares-notice">
			{m.shared_pending_notice({ count: data.pendingShares })}
			{#snippet actions()}
				<Button data-variant="secondary">
					{#snippet render({ props })}
						<a {...props} type={undefined} href={resolve('/(notebook)/shared')}>
							{m.shared_pending_notice_action()}
						</a>
					{/snippet}
				</Button>
			{/snippet}
		</Alert>
	{/if}

	{#if removed}
		<Alert kind="success" data-testid="deleted-alert">
			{removed.kind === 'note'
				? m.notes_deleted_note({ name: removed.name })
				: removed.count === 0
					? m.notes_deleted_folder_empty({ name: removed.name })
					: m.notes_deleted_folder({ name: removed.name, count: removed.count })}
			{binText(removed.bin)}
			{#snippet actions()}
				{#if removed?.bin === 'own'}
					<Button data-variant="secondary">
						{#snippet render({ props })}
							<a {...props} type={undefined} href={resolve('/(notebook)/trash')}>
								{m.notes_open_trash()}
							</a>
						{/snippet}
					</Button>
				{/if}
			{/snippet}
		</Alert>
	{/if}

	{#if showSteps}
		<OnboardingSteps
			connectorUrl={data.connectorUrl}
			connected={data.onboarding.connected}
			firstNote={data.onboarding.firstNote}
			activated={data.onboarding.activated}
		/>
	{/if}

	{#if form && 'template' in form && form.template === 'storage_full'}
		<Alert kind="error" data-testid="storage-full-alert">{m.storage_full()}</Alert>
	{/if}

	{#if form && 'template' in form && form.template === 'busy'}
		<Alert kind="error" data-testid="busy-alert">{m.notes_action_busy()}</Alert>
	{/if}

	{#if !data.onboarding.templateUsed && data.onboarding.notes.length === 0}
		<section class="flex flex-col gap-5" aria-labelledby="templates-title">
			<div class="flex flex-col gap-2">
				<h2 id="templates-title" class="text-2xl">{m.templates_title()}</h2>
				<p class="text-lg text-ink-soft">{m.templates_intro()}</p>
			</div>
			<div class="grid gap-5 sm:grid-cols-2">
				{#each [{ name: 'personal-project', title: m.template_project_title(), body: m.template_project_body() }, { name: 'llm-wiki', title: m.template_wiki_title(), body: m.template_wiki_body() }] as t (t.name)}
					<Card class="flex flex-col gap-4">
						<h3 class="text-xl">{t.title}</h3>
						<p class="text-ink-soft">{t.body}</p>
						<form method="POST" action="?/template" use:enhance class="mt-auto">
							<input type="hidden" name="template" value={t.name} />
							<Button type="submit" data-variant="secondary" data-testid="template-{t.name}">
								{m.templates_use()}
							</Button>
						</form>
					</Card>
				{/each}
			</div>
		</section>
	{/if}

	<section class="flex flex-col gap-4" aria-labelledby="favourites-title" data-testid="favourites">
		<h2 id="favourites-title" class="text-2xl sm:text-3xl">{m.notes_favourites()}</h2>
		{#if data.favourites.length === 0}
			<p class="text-lg text-ink-soft" data-testid="favourites-empty">
				{m.notes_favourites_empty()}
			</p>
		{:else}
			{@render notes(
				data.favourites.map((note) => ({ ...note, favourite: true })),
				'favourite-link'
			)}
		{/if}
	</section>

	{#if data.recent.length > 0}
		<section class="flex flex-col gap-4" aria-labelledby="recent-title" data-testid="recent">
			<h2 id="recent-title" class="text-2xl sm:text-3xl">{m.notes_recent()}</h2>
			{@render notes(data.recent, 'note-link')}
		</section>
	{/if}
</div>

<!--
	The notes of Favourites and Recent: one list with a line between rows on a phone, compact cards
	in two columns from 640 px. The whole row opens the note; the star beside the link marks it.
	A title takes two lines at most, and the folder and date share one line, the folder cut short.
-->
{#snippet notes(list: { path: string; updatedAt: Date; favourite: boolean }[], testid: string)}
	<ul
		class="flex flex-col rounded-card border border-line bg-surface sm:grid sm:grid-cols-2 sm:gap-3 sm:rounded-none sm:border-0 sm:bg-transparent"
		data-testid="note-list"
	>
		{#each list as note (note.path)}
			{@render card(note, testid)}
		{/each}
	</ul>
{/snippet}

{#snippet card(note: { path: string; updatedAt: Date; favourite: boolean }, testid: string)}
	{@const folder = folderOf(note.path)}
	{@const where = folder
		? m.notes_in_folder({ folder: readablePath(folder) })
		: m.notes_top_level()}
	{@const kind = kinds.get(folder)}
	{@const updated = m.notes_updated({ date: formatDateTime(note.updatedAt) })}
	<li
		class="relative border-line not-first:border-t first:rounded-t-card last:rounded-b-card sm:rounded-card sm:border sm:bg-surface sm:shadow-card"
		data-testid="note-card"
	>
		<a
			href={resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(note.path) })}
			data-testid={testid}
			class="group flex h-full items-start gap-3 rounded-[inherit] py-3 pr-14 pl-4 transition-colors hover:bg-wash sm:p-4 sm:pr-14"
		>
			<NoteIcon path={note.path} class="mt-0.5 hidden size-5 shrink-0 text-navy sm:block" />
			<span class="flex min-w-0 flex-col gap-0.5">
				<span
					class="line-clamp-2 font-note-title text-base leading-snug font-semibold wrap-anywhere group-hover:underline sm:text-lg"
				>
					{noteName(note.path)}
				</span>
				<span class="flex min-w-0 items-center gap-1.5 text-sm text-ink-muted">
					{#if kind}<SharedFolderIcon {kind} class="size-4 shrink-0 text-navy" />{/if}
					<!-- No white space inside the cut span, or it shows between the ellipsis and the dot. -->
					<span class="truncate">{where}</span>
					<span aria-hidden="true">·</span>
					<!-- The short date shows; the full text reaches screen readers once, and the hover. -->
					<time
						class="shrink-0 whitespace-nowrap"
						datetime={note.updatedAt.toISOString()}
						title={updated}
					>
						<span aria-hidden="true">{formatShortDateTime(note.updatedAt)}</span>
						<span class="sr-only">{updated}</span>
					</time>
				</span>
			</span>
		</a>
		<FavouriteStar
			path={note.path}
			favourite={note.favourite}
			class="absolute top-1/2 right-1 -translate-y-1/2 sm:right-2"
		/>
	</li>
{/snippet}
