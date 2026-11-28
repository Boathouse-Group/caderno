<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		/** Read by screen readers. */
		label?: string;
		/** Hides the spinner from screen readers, when visible text next to it says the same. */
		decorative?: boolean;
		size?: 'sm' | 'md' | 'lg';
		class?: ClassValue;
	}

	let { label, decorative = false, size = 'md', class: className }: Props = $props();
</script>

<span
	role={decorative ? undefined : 'status'}
	aria-hidden={decorative || undefined}
	class={['inline-flex items-center', className]}
>
	<svg
		aria-hidden="true"
		viewBox="0 0 24 24"
		class={[
			'animate-spin',
			size === 'sm' && 'size-5',
			size === 'md' && 'size-7',
			size === 'lg' && 'size-10'
		]}
	>
		<circle cx="12" cy="12" r="9" fill="none" class="stroke-line" stroke-width="3" />
		<path
			d="M21 12a9 9 0 0 0-9-9"
			fill="none"
			class="stroke-current"
			stroke-width="3"
			stroke-linecap="round"
		/>
	</svg>
	{#if !decorative}
		<span class="sr-only">{label ?? m.common_loading()}</span>
	{/if}
</span>
