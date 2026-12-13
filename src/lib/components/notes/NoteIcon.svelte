<script lang="ts">
	import FileText from '@lucide/svelte/icons/file-text';
	import type { ClassValue } from 'svelte/elements';
	import SkillIcon from '#lib/components/skills/SkillIcon.svelte';
	import { skillFolderOf } from '#lib/notes/skills.ts';

	interface Props {
		path: string;
		class?: ClassValue;
	}

	let { path, class: className }: Props = $props();
</script>

<!-- The icon of a note in a list: the puzzle piece for a skill, the page for any other note. -->
{#if skillFolderOf(path) !== null}
	<SkillIcon class={className} />
{:else}
	<FileText aria-hidden="true" class={className} />
{/if}
