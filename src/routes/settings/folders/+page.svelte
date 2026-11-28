<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import FileText from '@lucide/svelte/icons/file-text';
	import FolderClosed from '@lucide/svelte/icons/folder-closed';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { m } from '#lib/paraglide/messages.js';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { noteName } from '#lib/notes/tree.ts';
	import Badge from '#lib/components/ui/Badge.svelte';
	import Card from '#lib/components/ui/Card.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const rowClass =
		'flex min-h-11 flex-wrap items-center justify-between gap-3 rounded-control px-3 py-3 hover:bg-wash';
</script>

<svelte:head>
	<title>{m.settings_tab_folders()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-8">
	<div class="flex flex-col gap-3 text-lg text-ink-soft">
		<p>{m.settings_folders_private_intro()}</p>
		<p>{m.settings_folders_protected_intro()}</p>
		<p>{m.settings_folders_change()}</p>
	</div>

	{#if data.folders.length === 0 && data.notes.length === 0}
		<EmptyState title={m.settings_folders_empty()} description={m.settings_folders_empty_body()}>
			{#snippet icon()}<ShieldCheck aria-hidden="true" class="size-8" />{/snippet}
		</EmptyState>
	{/if}

	{#if data.folders.length > 0}
		<section class="flex flex-col gap-4" aria-labelledby="marked-folders">
			<h2 id="marked-folders" class="text-2xl">{m.settings_folders_folders_title()}</h2>
			<Card padding="sm">
				<ul class="divide-y divide-line" data-testid="marked-folders">
					{#each data.folders as folder (folder.path)}
						<li class="py-1">
							<a
								href={resolve('/(notebook)/folder/[...path]', {
									path: encodeNotePath(folder.path)
								})}
								class={rowClass}
								data-testid="marked-folder"
							>
								<span class="flex min-w-0 items-center gap-2 text-lg font-semibold">
									<FolderClosed aria-hidden="true" class="size-5 shrink-0 text-navy" />
									<span class="min-w-0 wrap-anywhere">{folder.path}</span>
								</span>
								<span class="flex flex-wrap gap-2">
									{#if folder.ownPrivate}
										<Badge tone="outline">
											<EyeOff aria-hidden="true" class="size-4" />
											{m.settings_folder_private()}
										</Badge>
									{/if}
									{#if folder.ownProtected}
										<Badge tone="outline">
											<ShieldCheck aria-hidden="true" class="size-4" />
											{m.settings_folder_protected()}
										</Badge>
									{/if}
								</span>
							</a>
						</li>
					{/each}
				</ul>
			</Card>
		</section>
	{/if}

	{#if data.notes.length > 0}
		<section class="flex flex-col gap-4" aria-labelledby="protected-notes">
			<h2 id="protected-notes" class="text-2xl">{m.settings_folders_notes_title()}</h2>
			<p class="text-ink-soft">{m.settings_folders_notes_hint()}</p>
			<Card padding="sm">
				<ul class="divide-y divide-line" data-testid="protected-notes">
					{#each data.notes as path (path)}
						<li class="py-1">
							<a
								href={resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(path) })}
								class={rowClass}
								data-testid="protected-note"
							>
								<span class="flex min-w-0 flex-col">
									<span class="flex items-center gap-2 text-lg font-semibold">
										<FileText aria-hidden="true" class="size-5 shrink-0 text-navy" />
										<span class="min-w-0 wrap-anywhere">{noteName(path)}</span>
									</span>
									{#if path.includes('/')}
										<span class="wrap-anywhere text-ink-muted">
											{path.slice(0, path.lastIndexOf('/'))}
										</span>
									{/if}
								</span>
								<Badge tone="outline">
									<ShieldCheck aria-hidden="true" class="size-4" />
									{m.settings_folder_protected()}
								</Badge>
							</a>
						</li>
					{/each}
				</ul>
			</Card>
		</section>
	{/if}
</div>
