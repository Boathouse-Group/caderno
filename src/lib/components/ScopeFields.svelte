<script lang="ts">
	import BookOpen from '@lucide/svelte/icons/book-open';
	import FolderTree from '@lucide/svelte/icons/folder-tree';
	import Folders from '@lucide/svelte/icons/folders';
	import Lock from '@lucide/svelte/icons/lock';
	import PencilLine from '@lucide/svelte/icons/pencil-line';
	import Search from '@lucide/svelte/icons/search';
	import { Input, InputGroup } from '@ui-sdk/svelte/input';
	import { onMount } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Checkbox from '#lib/components/ui/Checkbox.svelte';
	import { FieldDescription, FieldLegend, FieldSet } from '@ui-sdk/svelte/field';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import SharedFolderIcon from '#lib/components/notes/SharedFolderIcon.svelte';
	import { readablePath } from '#lib/notes/mount-path.ts';
	import type { ScopeChoice } from '#lib/notes/shared-folder.ts';

	/** What an assistant may do and see: shared by the connect page and API tokens. */
	interface Props {
		access: 'read' | 'write';
		folders: 'all' | 'some';
		folderIds: string[];
		folderList: ScopeChoice[];
		folderError?: boolean;
	}

	let {
		access = $bindable(),
		folders = $bindable(),
		folderIds = $bindable(),
		folderList,
		folderError = false
	}: Props = $props();

	/** Without a search, the list shows this many folders, the ones changed last. */
	const RECENT = 5;

	const uid = $props.id();
	const noneId = `folders-${uid}-none`;
	const errorId = `folders-${uid}-error`;

	let mounted = $state(false);
	let query = $state('');
	onMount(() => (mounted = true));

	const fold = (s: string) =>
		s
			.normalize('NFD')
			.replace(/\p{Diacritic}/gu, '')
			.toLowerCase();

	const recent = $derived(
		new Set(
			folderList
				.filter((f) => f.lastUsed)
				.sort((a, b) => b.lastUsed!.getTime() - a.lastUsed!.getTime())
				.slice(0, RECENT)
				.map((f) => f.id)
		)
	);
	// When fewer folders than that have notes, the first of the others fill the places.
	const filler = $derived(
		new Set(
			folderList
				.filter((f) => !recent.has(f.id))
				.slice(0, RECENT - recent.size)
				.map((f) => f.id)
		)
	);
	const matches = $derived(
		query.trim() ? folderList.filter((f) => fold(f.path).includes(fold(query.trim()))) : []
	);
	// Chosen folders always stay, so they stay in the form; before hydration, the full list.
	const shown = $derived(
		!mounted
			? folderList
			: folderList.filter(
					(f) =>
						folderIds.includes(f.id) ||
						(query.trim() ? matches.includes(f) : recent.has(f.id) || filler.has(f.id))
				)
	);
</script>

<FieldSet>
	<FieldLegend>{m.connect_access_label()}</FieldLegend>
	<div class="grid max-w-choices gap-4 sm:grid-cols-2" data-testid="scope-access">
		<RadioCard
			name="access"
			value="read"
			title={m.connect_access_read()}
			description={m.connect_access_read_hint()}
			bind:group={access}
		>
			{#snippet icon()}<BookOpen aria-hidden="true" class="size-5" />{/snippet}
		</RadioCard>
		<RadioCard
			name="access"
			value="write"
			title={m.connect_access_write()}
			description={m.connect_access_write_hint()}
			bind:group={access}
		>
			{#snippet icon()}<PencilLine aria-hidden="true" class="size-5" />{/snippet}
		</RadioCard>
	</div>
</FieldSet>

<!-- The ids are ours, so the set is described before hydration too. -->
<FieldSet aria-describedby={folderList.length === 0 ? noneId : undefined}>
	<FieldLegend>{m.connect_folders_label()}</FieldLegend>
	{#if folderList.length === 0}
		<FieldDescription id={noneId}>{m.connect_folders_none()}</FieldDescription>
	{/if}
	<div class="grid max-w-choices gap-4 sm:grid-cols-2">
		<RadioCard
			name="folders"
			value="all"
			title={m.connect_folders_all()}
			description={m.connect_folders_all_hint()}
			bind:group={folders}
		>
			{#snippet icon()}<Folders aria-hidden="true" class="size-5" />{/snippet}
		</RadioCard>
		<RadioCard
			name="folders"
			value="some"
			title={m.connect_folders_some()}
			description={m.connect_folders_some_hint()}
			disabled={folderList.length === 0}
			bind:group={folders}
		>
			{#snippet icon()}<FolderTree aria-hidden="true" class="size-5" />{/snippet}
		</RadioCard>
	</div>
</FieldSet>

{#if folderList.length > 0}
	<!--
		Always in the page and hidden by CSS until "Only some folders" is checked, so without
		JavaScript it works as the full list. The search and the recent five need JavaScript.
	-->
	<FieldSet
		aria-describedby={folderError ? errorId : undefined}
		class="-mt-4 max-w-choices rounded-card border border-line bg-paper p-5 sm:p-6 [form:not(:has(input[name=folders][value=some]:checked))_&]:hidden"
	>
		<FieldLegend>{m.connect_folders_pick()}</FieldLegend>
		{#if mounted}
			<InputGroup>
				<Search aria-hidden="true" />
				<Input
					type="search"
					aria-label={m.connect_folders_search()}
					placeholder={m.connect_folders_search()}
					autocomplete="off"
					enterkeyhint="search"
					bind:value={query}
					onkeydown={(event: KeyboardEvent) => {
						// Enter filters; it never submits the form around the list.
						if (event.key === 'Enter') event.preventDefault();
					}}
					data-testid="folder-search"
				/>
			</InputGroup>
			<p class="text-base text-ink-muted" role="status" data-testid="folder-search-status">
				{#if query.trim() && matches.length === 0}
					{m.connect_folders_no_match({ q: query.trim() })}
				{:else if !query.trim() && folderList.length > RECENT}
					{m.connect_folders_recent()}
				{/if}
			</p>
		{/if}
		<div class="flex flex-col gap-1" data-testid="folder-choices">
			{#each shown as folder (folder.id)}
				<Checkbox
					name="folderIds"
					value={folder.id}
					label={readablePath(folder.path)}
					bind:group={folderIds}
				>
					{#snippet icon()}
						{#if folder.kind}
							<SharedFolderIcon
								kind={folder.kind}
								class="mr-1.5 inline-block size-5 align-[-0.2em] text-navy"
							/>
						{/if}
					{/snippet}
					{#snippet aside()}
						<span class="text-base text-ink-muted">
							{m.connect_folder_notes({ count: folder.notes })}
						</span>
					{/snippet}
				</Checkbox>
			{/each}
		</div>
		{#if folderError}
			<p id={errorId} class="text-base font-semibold text-danger">{m.connect_folders_invalid()}</p>
		{/if}
	</FieldSet>
{/if}

<p class="flex items-start gap-3 text-lg text-ink-soft">
	<Lock aria-hidden="true" class="mt-1 size-5 shrink-0 text-navy" />
	{m.connect_private_note()}
</p>
