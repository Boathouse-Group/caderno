<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';

	interface Props {
		title: string;
		description?: string;
		/** A large icon or illustration. */
		icon?: Snippet;
		/** Steps, buttons or anything else under the text. */
		children?: Snippet;
		class?: ClassValue;
	}

	let { title, description, icon, children, class: className }: Props = $props();
</script>

<section class={['rounded-card border border-line bg-surface p-8 shadow-card sm:p-12', className]}>
	<div class="flex max-w-2xl flex-col gap-4">
		{#if icon}
			<div class="grid size-14 place-items-center rounded-card bg-sky text-ink">
				{@render icon()}
			</div>
		{/if}
		<h2 class="text-3xl sm:text-4xl">{title}</h2>
		{#if description}
			<p class="text-xl text-ink-soft">{description}</p>
		{/if}
		{#if children}
			<div class="mt-2">{@render children()}</div>
		{/if}
	</div>
</section>
