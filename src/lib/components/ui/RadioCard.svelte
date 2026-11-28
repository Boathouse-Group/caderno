<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';

	interface Props {
		name: string;
		value: string;
		group?: string;
		title: string;
		description?: string;
		/** A small visual (usually an icon) shown before the title. */
		icon?: Snippet;
		disabled?: boolean;
		class?: ClassValue;
	}

	let {
		name,
		value,
		group = $bindable(),
		title,
		description,
		icon,
		disabled = false,
		class: className
	}: Props = $props();
</script>

<label
	class={[
		'group relative flex cursor-pointer items-start gap-4 rounded-control border border-line bg-surface p-5 sm:p-6',
		'transition-colors duration-150',
		// The active card: the selection colour inside a navy outline.
		'not-has-checked:hover:bg-wash has-checked:border-navy has-checked:bg-selection has-checked:outline has-checked:outline-navy',
		'has-focus-visible:[outline:var(--focus-ring)] has-focus-visible:[outline-offset:var(--focus-offset)]',
		disabled && 'cursor-not-allowed opacity-50',
		className
	]}
>
	<input type="radio" class="peer sr-only" {name} {value} {disabled} bind:group />
	<span
		aria-hidden="true"
		class="mt-1 grid size-5 shrink-0 place-items-center rounded-full border border-ink-muted bg-surface peer-checked:border-navy peer-checked:bg-sky"
	>
		<span class="size-2 rounded-full bg-ink opacity-0 group-has-checked:opacity-100"></span>
	</span>
	<span class="flex flex-col gap-1">
		<span class="flex items-center gap-2 text-xl font-semibold">
			{#if icon}{@render icon()}{/if}
			{title}
		</span>
		{#if description}
			<span class="text-base text-ink-soft">{description}</span>
		{/if}
	</span>
</label>
