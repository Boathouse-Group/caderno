<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { HOME_LINE_STROKE, type LineDrawing } from '#lib/brand.ts';

	interface Props {
		drawing: LineDrawing;
		/** Stretched to the box it is given (`preserveAspectRatio="none"`), or scaled whole. */
		stretch?: boolean;
		/**
		 * The background: on white the hand is navy and the steps sky, on ink the hand is white
		 * and the steps sky, and on a sun or sky fill both are ink.
		 */
		on?: 'white' | 'ink' | 'fill';
		/** Shows only the viewBox, for a window on a longer line, instead of the caps beyond it. */
		clip?: boolean;
		class?: ClassValue;
		style?: string;
	}

	let {
		drawing,
		stretch = false,
		on = 'white',
		clip = false,
		class: className,
		style
	}: Props = $props();
</script>

<!--
	Decorative: the line of the Passagem mark, with round caps and a stroke that stays
	HOME_LINE_STROKE px however the drawing is scaled. Visible overflow keeps the caps at the
	edges of the box, unless the drawing is a window on a longer line.
-->
<svg
	aria-hidden="true"
	focusable="false"
	viewBox={drawing.viewBox}
	preserveAspectRatio={stretch ? 'none' : undefined}
	fill="none"
	stroke-width={HOME_LINE_STROKE}
	stroke-linecap="round"
	stroke-linejoin="round"
	class={['block', clip ? 'overflow-hidden' : 'overflow-visible', className]}
	{style}
	data-testid="home-line"
>
	{#if drawing.hand}
		<path
			d={drawing.hand}
			class={[
				on === 'white' && 'stroke-navy',
				on === 'ink' && 'stroke-paper',
				on === 'fill' && 'stroke-ink'
			]}
			vector-effect="non-scaling-stroke"
		/>
	{/if}
	{#if drawing.steps}
		<path
			d={drawing.steps}
			class={on === 'fill' ? 'stroke-ink' : 'stroke-sky'}
			vector-effect="non-scaling-stroke"
		/>
	{/if}
</svg>
