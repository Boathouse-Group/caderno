<script lang="ts">
	import { resolve } from '$app/paths';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import FileText from '@lucide/svelte/icons/file-text';
	import Folder from '@lucide/svelte/icons/folder';
	import FolderOpen from '@lucide/svelte/icons/folder-open';
	import Lock from '@lucide/svelte/icons/lock';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { m } from '#lib/paraglide/messages.js';
	import { isSkillsFolder, SKILLS_FOLDER } from '#lib/notes/skills.ts';
	import type { TreeFolder, TreeNote } from '#lib/notes/tree.ts';

	/**
	 * An upright puzzle piece: a 14-unit square (3 to 17 by 7 to 21) with corners of 1.5, a round
	 * knob out of its top and right sides and a round socket into its bottom and left sides. Each
	 * knob and socket is a circle of radius √5 whose 2-unit neck sits on the side's middle.
	 */
	const PUZZLE =
		'M4.5 7H9A2.236 2.236 0 1 1 11 7H15.5A1.5 1.5 0 0 1 17 8.5V13A2.236 2.236 0 1 1 17 15V19.5A1.5 1.5 0 0 1 15.5 21H11A2.236 2.236 0 1 0 9 21H4.5A1.5 1.5 0 0 1 3 19.5V15A2.236 2.236 0 1 0 3 13V8.5A1.5 1.5 0 0 1 4.5 7Z';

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
</script>

{#snippet list(folder: TreeFolder)}
	<ul class="flex flex-col gap-0.5">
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
								<!-- The piece's body (3 to 17 by 7 to 21) at 0.47, centred at (12, 12.85): as far from
								the folder's top line as from its bottom one, with the top knob clear of the line. Its
								edge is the folder's navy stroke, thin enough to leave the knobs open. -->
								<path
									d={PUZZLE}
									transform="translate(12 12.85) scale(0.47) translate(-10 -14)"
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
					<div class="ml-4 border-l border-line pl-2">
						{@render list(child)}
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
					{#if note.builtIn}
						<Sparkles aria-hidden="true" class="size-4 shrink-0 text-ink-muted" />
						<span class="truncate">
							{note.name}<span class="sr-only">, {m.skills_built_in()}</span>
						</span>
					{:else}
						<FileText aria-hidden="true" class="size-4 shrink-0 text-ink-muted" />
						<span class="truncate">{note.name}</span>
					{/if}
				</a>
			</li>
		{/each}
	</ul>
{/snippet}

{@render list(root)}
