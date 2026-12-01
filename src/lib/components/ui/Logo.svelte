<script lang="ts">
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import type { ClassValue } from 'svelte/elements';
	import { MARK, MARK_LINE_VIEWBOX } from '#lib/brand.ts';

	interface Props {
		size?: 'sm' | 'md' | 'lg';
		/** Shows the mark alone, with the name for screen readers only. */
		markOnly?: boolean;
		/**
		 * The background it sits on: navy and sky on white, white and sky on ink, all ink on sky
		 * (also the one-colour version).
		 */
		on?: 'white' | 'ink' | 'sky';
		class?: ClassValue;
	}

	let { size = 'md', markOnly = false, on = 'white', class: className }: Props = $props();
</script>

<span
	class={[
		'inline-flex items-center gap-2 font-display font-semibold tracking-tight',
		on === 'ink' ? 'text-paper' : 'text-ink',
		size === 'sm' && 'text-xl',
		size === 'md' && 'text-2xl',
		size === 'lg' && 'text-4xl',
		className
	]}
	data-testid="logo"
>
	<!-- The drawing of the 100 × 100 mark, cropped to its line. -->
	<svg
		aria-hidden="true"
		viewBox={MARK_LINE_VIEWBOX}
		fill="none"
		stroke-width={MARK.strokeWidth}
		stroke-linecap="round"
		stroke-linejoin="round"
		class={[
			'shrink-0',
			size === 'sm' && 'h-6 w-12',
			size === 'md' && 'h-7 w-14',
			size === 'lg' && 'h-10 w-20'
		]}
	>
		<path
			d={MARK.hand}
			class={[
				on === 'white' && 'stroke-navy',
				on === 'ink' && 'stroke-paper',
				on === 'sky' && 'stroke-ink'
			]}
		/>
		<path d={MARK.steps} class={on === 'sky' ? 'stroke-ink' : 'stroke-sky'} />
	</svg>
	<span class={markOnly ? 'sr-only' : undefined}>{PUBLIC_APP_NAME}</span>
</span>
