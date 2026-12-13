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
	import { isSkillsFolder, SKILLS_FOLDER } from '#lib/notes/skills.ts';
	import type { TreeFolder, TreeNote } from '#lib/notes/tree.ts';
	import NoteIcon from './NoteIcon.svelte';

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
		{#each folder.folders as child (child.path)}
			<li class="relative">
				<!-- Outside the summary, which only opens and closes the folder. -->
				<a
					href={resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(child.path) })}
					aria-label={m.notes_open_folder({ name: child.name })}
					aria-current={child.path === shown ? 'page' : undefined}
					title={m.notes_open_folder({ name: child.name })}
					data-testid="folder-link"
					class="absolute top-0 right-0 grid size-11 place-items-center rounded-control text-navy hover:bg-wash lg:size-9"
				>
					<FolderOpen aria-hidden="true" class="size-4" />
				</a>
				<!-- The summary itself tells screen readers whether the folder is open, at every level. -->
				<details open={isOpen(child)}>
					<summary
						class={[
							'flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control py-1.5 pr-12 pl-2 font-semibold lg:min-h-9 lg:pr-10 [&::-webkit-details-marker]:hidden',
							child.path === shown ? 'bg-selection' : 'hover:bg-wash'
						]}
					>
						<!-- Turned only by its own folder: a group variant would follow any open ancestor. -->
						<ChevronRight
							aria-hidden="true"
							class="size-3.5 shrink-0 transition-transform [details[open]>summary>&]:rotate-90"
						/>
						<Folder aria-hidden="true" class="size-4 shrink-0 text-navy">
							{#if isSkillsFolder(child.path)}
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
						<span class="truncate">{child.name}</span>
						{#if child.isPrivate}
							<Lock aria-hidden="true" class="size-3.5 shrink-0 text-ink-muted" />
						{/if}
					</summary>
					<div class={level < INDENTED_LEVELS ? 'ml-3.5 border-l border-line pl-0.5' : undefined}>
						{@render list(child, level + 1)}
					</div>
				</details>
			</li>
		{/each}
		{#each folder.notes as note (note.builtIn ? `built-in:${note.name}` : note.path)}
			<li>
				<a
					href={note.builtIn
						? resolve('/(notebook)/skills/[name]', { name: note.name })
						: resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(note.path) })}
					data-testid={note.builtIn ? 'built-in-skill-link' : 'note-link'}
					aria-current={isCurrent(note) ? 'page' : undefined}
					class={[
						'flex min-h-11 items-center gap-2 rounded-control px-2 py-1.5 lg:min-h-9',
						isCurrent(note) ? 'bg-selection font-semibold' : 'hover:bg-wash'
					]}
				>
					<NoteIcon path={note.path} class="size-4 shrink-0 text-ink-muted" />
					{#if note.builtIn}
						<span class="truncate">
							{note.name}<span class="sr-only">, {m.skills_built_in()}</span>
						</span>
					{:else}
						<span class="truncate">{note.name}</span>
					{/if}
				</a>
			</li>
		{/each}
	</ul>
{/snippet}

{@render list(root, 0)}
