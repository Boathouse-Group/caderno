<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { LOGO_LINE } from '#lib/brand.ts';

	let { class: className }: { class?: ClassValue } = $props();
</script>

<!--
	Decorative: the logo drawn out across the width it is given, 24 px tall, stretched by
	`preserveAspectRatio="none"` while the stroke keeps 2.5 px. Visible overflow keeps the round
	caps at the edges of the box.
-->
<svg
	aria-hidden="true"
	focusable="false"
	viewBox={LOGO_LINE.viewBox}
	preserveAspectRatio="none"
	fill="none"
	stroke-width={LOGO_LINE.strokeWidth}
	stroke-linecap="round"
	stroke-linejoin="round"
	class={['block h-6 w-full overflow-visible', className]}
	data-testid="logo-line"
>
	<path d={LOGO_LINE.hand} class="stroke-navy" vector-effect="non-scaling-stroke" />
	<path d={LOGO_LINE.steps} class="stroke-sky" vector-effect="non-scaling-stroke" />
</svg>
