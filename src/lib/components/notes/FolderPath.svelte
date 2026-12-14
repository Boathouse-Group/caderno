<script lang="ts">
	import { isFixedMountPath, readablePath } from '#lib/notes/mount-path.ts';
	import type { SharedKind } from '#lib/notes/shared-folder.ts';
	import SharedFolderIcon from './SharedFolderIcon.svelte';

	interface Props {
		/** A folder's or a note's path. */
		path: string;
		/**
		 * Whose it is, for a path in a shared folder or the team space. Without it, a path at the
		 * default place of a shared folder still gets the icon, since the path itself says it.
		 */
		kind?: SharedKind | null;
	}

	let { path, kind }: Props = $props();

	const shown = $derived(kind ?? (isFixedMountPath(path) ? 'share' : null));
</script>

<!-- A path in running text. The icon tells a shared folder from a folder of one's own with its name. -->
{#if shown}<SharedFolderIcon
		kind={shown}
		class="mr-1 inline-block size-[1.1em] shrink-0 align-[-0.15em] text-navy"
	/>{/if}{readablePath(path)}
