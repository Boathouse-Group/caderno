<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Activity from '@lucide/svelte/icons/activity';
	import { m } from '#lib/paraglide/messages.js';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { folderLabel } from '#lib/notes/shared-folder.ts';
	import { formatRelative } from '#lib/format.ts';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import PathChange from '#lib/components/PathChange.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const kindLabel = (kind: string) =>
		({
			create: m.history_kind_create(),
			update: m.history_kind_update(),
			move: m.history_kind_move(),
			delete: m.history_kind_delete(),
			restore: m.history_kind_restore()
		})[kind] ?? kind;

	type FolderLine = (typeof data.folderChanges)[number];

	const folderKindLabel = (kind: FolderLine['kind']) =>
		({
			created: m.activity_folder_created,
			renamed: m.activity_folder_renamed,
			moved: m.activity_folder_moved,
			deleted: m.activity_folder_deleted
		})[kind]();

	type Change = (typeof data.activity)[number]['changes'][number];

	const folderList = (ids: string[]) =>
		ids
			.map((id) => (data.folders[id] ? folderLabel(data.folders[id]) : m.activity_folder_gone()))
			.join(', ');

	/** One line per part of a change: the access, the folder choice, and the folders that moved. */
	function changeParts(change: Change): string[] {
		const parts: string[] = [];
		if (change.access) {
			parts.push(
				m.activity_change_access({
					access: change.access === 'write' ? m.connect_access_write() : m.connect_access_read()
				})
			);
		}
		if (change.allFolders !== null) {
			parts.push(
				m.activity_change_folders({
					folders: change.allFolders ? m.connect_folders_all() : m.connect_folders_some()
				})
			);
		}
		if (change.foldersAdded.length) {
			parts.push(m.activity_change_added({ folders: folderList(change.foldersAdded) }));
		}
		if (change.foldersRemoved.length) {
			parts.push(m.activity_change_removed({ folders: folderList(change.foldersRemoved) }));
		}
		return parts;
	}
</script>

<svelte:head>
	<title>{m.settings_tab_activity()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-8">
	<p class="text-lg text-ink-soft">{m.activity_intro()}</p>
	{#if data.activity.length === 0 && data.folderChanges.length === 0}
		<EmptyState title={m.activity_empty()} description={m.activity_empty_body()}>
			{#snippet icon()}<Activity aria-hidden="true" class="size-8" />{/snippet}
			<Button data-variant="secondary">
				{#snippet render({ props })}
					<a {...props} type={undefined} href={resolve('/settings/connections')}>
						{m.activity_empty_action()}
					</a>
				{/snippet}
			</Button>
		</EmptyState>
	{:else}
		<ul class="flex flex-col gap-5">
			{#each data.activity as c (c.id)}
				<Card as="li" class="flex flex-col gap-4" data-testid="activity-card">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<h2 class="text-2xl">{c.name}</h2>
						<div class="flex flex-wrap gap-2">
							<Badge tone="sun">{m.activity_reads({ count: c.reads })}</Badge>
							<Badge tone="navy">{m.activity_writes({ count: c.writes })}</Badge>
							{#if c.status === 'revoked'}<Badge tone="outline">{m.activity_revoked()}</Badge>{/if}
						</div>
					</div>
					{#if c.recent.length > 0}
						<ul class="flex flex-col gap-1">
							{#each c.recent as change (change.id)}
								{#if change.on === 'folder'}
									{@render folderLine(change)}
								{:else}
									<li class="flex flex-wrap items-baseline gap-x-3 text-lg">
										<span class="text-ink-muted">{formatRelative(change.createdAt)}</span>
										<span class="font-semibold">{kindLabel(change.kind)}</span>
										{#if change.kind === 'delete'}
											<span class="break-words">{change.path}</span>
										{:else}
											<a
												href={resolve(`/history/[...path]?v=${change.version}`, {
													path: encodeNotePath(change.path)
												})}
												class="inline-flex min-h-11 items-center break-words underline underline-offset-4"
											>
												{change.path}
											</a>
										{/if}
									</li>
								{/if}
							{/each}
						</ul>
					{:else}
						<p class="text-ink-muted">{m.activity_no_changes()}</p>
					{/if}
					{#if c.changes.length > 0}
						<div class="flex flex-col gap-2" data-testid="activity-access-changes">
							<h3 class="text-xl font-semibold">{m.activity_changes_title()}</h3>
							<ul class="flex flex-col gap-1">
								{#each c.changes as change (change.id)}
									<li class="flex flex-wrap items-baseline gap-x-3 text-lg">
										<span class="text-ink-muted">{formatRelative(change.createdAt)}</span>
										<span class="break-words">{changeParts(change).join(' · ')}</span>
									</li>
								{/each}
							</ul>
						</div>
					{/if}
				</Card>
			{/each}
			{#if data.folderChanges.length > 0}
				<Card as="li" class="flex flex-col gap-4" data-testid="activity-folder-changes">
					<h2 class="text-2xl">{m.activity_other_folders_title()}</h2>
					<ul class="flex flex-col gap-1">
						{#each data.folderChanges as change (change.id)}
							{@render folderLine(change, change.byYou ? m.history_by_you() : m.history_by_other())}
						{/each}
					</ul>
				</Card>
			{/if}
		</ul>
	{/if}
</div>

{#snippet folderLine(change: FolderLine, author?: string)}
	<li class="flex flex-wrap items-baseline gap-x-3 text-lg">
		<span class="text-ink-muted">{formatRelative(change.createdAt)}</span>
		<span class="font-semibold">{folderKindLabel(change.kind)}</span>
		<PathChange from={change.previousPath} to={change.path} />
		{#if author}<span class="text-ink-muted">{author}</span>{/if}
	</li>
{/snippet}
