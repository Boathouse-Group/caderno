<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { resolve } from '$app/paths';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Folder from '@lucide/svelte/icons/folder';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import Lock from '@lucide/svelte/icons/lock';
	import { PUZZLE } from '#lib/components/skills/SkillIcon.svelte';
	import { fullNames } from '#lib/notes/cut-names.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { withOwner } from '#lib/notes/shared-folder.ts';
	import { isSkillsFolder, SKILLS_FOLDER } from '#lib/notes/skills.ts';
	import { isFolder, type TreeFolder, type TreeItem, type TreeNote } from '#lib/notes/tree.ts';
	import NoteIcon from './NoteIcon.svelte';
	import SharedFolderIcon from './SharedFolderIcon.svelte';

	interface Props {
		root: TreeFolder;
		/** Path of the note on screen, to highlight it and open its folders. */
		current?: string;
		/** Name of the built-in skill on screen, to highlight it and open the Skills folder. */
		skill?: string;
		/** Path of the folder on screen, to highlight it and open it with its parents. */
		folder?: string;
	}

	let { root, current, skill, folder: shown }: Props = $props();

	const isOpen = (folder: TreeFolder) =>
		[current, shown].some((path) => path !== undefined && path.startsWith(`${folder.path}/`)) ||
		shown === folder.path ||
		(skill !== undefined && folder.path === SKILLS_FOLDER);

	const isCurrent = (note: TreeNote) =>
		note.builtIn ? note.name === skill : note.path === current;

	/** A folder can have the name of a note with its `.md`, so each kind has its own keys. */
	const rowKey = (item: TreeItem) =>
		isFolder(item)
			? `folder:${item.path}`
			: item.builtIn
				? `built-in:${item.name}`
				: `note:${item.path}`;

	/**
	 * Levels that are indented, each with its line under the folder's arrow. Deeper ones keep the
	 * indent of the last, so a deep name keeps its room; the nested lists still carry the level.
	 */
	const INDENTED_LEVELS = 4;

	// A refresh can move the row that has the focus, and a moved element loses it.
	let tree: HTMLElement | undefined;
	let focused: HTMLElement | null = null;
	const keepTree: Attachment<HTMLElement> = (node) => {
		tree = node;
	};

	$effect.pre(() => {
		void root;
		const active = document.activeElement;
		focused = active instanceof HTMLElement && tree?.contains(active) ? active : null;
	});

	$effect(() => {
		void root;
		if (focused?.isConnected && document.activeElement === document.body)
			focused.focus({ preventScroll: true });
		focused = null;
	});
</script>

{#snippet list(folder: TreeFolder, level: number)}
	<ul
		class="flex flex-col gap-0.5"
		{@attach level === 0 && fullNames}
		{@attach level === 0 && keepTree}
	>
		{#each folder.items as item (rowKey(item))}
			{#if isFolder(item)}
				<!-- Through a binding, which writes it only when it changes: an attribute is written again at
				each refresh, and closes the folders the person opened. -->
				{@const open = isOpen(item)}
				{@const openLabel = m.notes_open_folder({ name: withOwner(item.name, item.shared) })}
				<li class="relative">
					<!-- Outside the summary, which only opens and closes the folder. -->
					<a
						href={resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(item.path) })}
						aria-label={openLabel}
						aria-current={item.path === shown ? 'page' : undefined}
						title={openLabel}
						data-testid="folder-link"
						class="absolute top-0 right-0 grid size-11 place-items-center rounded-control text-navy hover:bg-wash lg:size-9"
					>
						<FolderOpen aria-hidden="true" class="size-4" />
					</a>
					<!-- The summary itself tells screen readers whether the folder is open, at every level. -->
					<details bind:open={() => open, () => {}}>
						<summary
							class={[
								'flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control py-1.5 pr-12 pl-2 font-semibold lg:min-h-9 lg:pr-10 [&::-webkit-details-marker]:hidden',
								item.path === shown ? 'bg-selection' : 'hover:bg-wash'
							]}
						>
							<!-- Turned only by its own folder: a group variant would follow any open ancestor. -->
							<ChevronRight
								aria-hidden="true"
								class="size-3.5 shrink-0 transition-transform [details[open]>summary>&]:rotate-90"
							/>
							{#if item.shared}
								<SharedFolderIcon kind={item.shared.kind} class="size-4 shrink-0 text-navy" />
							{:else}
								<Folder aria-hidden="true" class="size-4 shrink-0 text-navy">
									{#if isSkillsFolder(item.path)}
										<!-- The piece's body (3 to 17 by 7 to 21) at 0.47, centred at (12, 13.55): with its edge
										it spans 7.9 to 17.2, clear of the folder's top line (7) and bottom line (19). Its
										edge is the folder's navy stroke, thin enough to leave the knobs open. -->
										<path
											d={PUZZLE}
											transform="translate(12 13.55) scale(0.47) translate(-10 -14)"
											stroke-width="1.5"
											class="fill-sky"
											data-testid="skills-folder-mark"
										/>
									{/if}
								</Folder>
							{/if}
							<span class="truncate">{item.name}</span>
							{#if item.isPrivate}
								<Lock aria-hidden="true" class="size-3.5 shrink-0 text-ink-muted" />
							{/if}
						</summary>
						<div class={level < INDENTED_LEVELS ? 'ml-3.5 border-l border-line pl-0.5' : undefined}>
							{@render list(item, level + 1)}
						</div>
					</details>
				</li>
			{:else}
				<li>
					<!-- The left padding is that of a folder's row, its arrow and the gap: the icons line up. -->
					<a
						href={item.builtIn
							? resolve('/(notebook)/skills/[name]', { name: item.name })
							: resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(item.path) })}
						data-testid={item.builtIn ? 'built-in-skill-link' : 'note-link'}
						aria-current={isCurrent(item) ? 'page' : undefined}
						class={[
							'flex min-h-11 items-center gap-2 rounded-control py-1.5 pr-2 pl-7.5 lg:min-h-9',
							isCurrent(item) ? 'bg-selection font-semibold' : 'hover:bg-wash'
						]}
					>
						<NoteIcon path={item.path} class="size-4 shrink-0 text-ink-muted" />
						{#if item.builtIn}
							<span class="truncate">
								{item.name}<span class="sr-only">, {m.skills_built_in()}</span>
							</span>
						{:else}
							<span class="truncate">{item.name}</span>
						{/if}
					</a>
				</li>
			{/if}
		{/each}
	</ul>
{/snippet}

{@render list(root, 0)}
