<script module lang="ts">
	/**
	 * An upright puzzle piece in a 24 × 24 view box: a 14-unit square (3 to 17 by 7 to 21) with
	 * corners of 1.5, a round knob out of its top and right sides and a round socket into its bottom
	 * and left sides. Each knob and socket is a circle of radius √5 whose 2-unit neck sits on the
	 * side's middle. The mark of a skills folder is this shape too.
	 */
	export const PUZZLE =
		'M4.5 7H9A2.236 2.236 0 1 1 11 7H15.5A1.5 1.5 0 0 1 17 8.5V13A2.236 2.236 0 1 1 17 15V19.5A1.5 1.5 0 0 1 15.5 21H11A2.236 2.236 0 1 0 9 21H4.5A1.5 1.5 0 0 1 3 19.5V15A2.236 2.236 0 1 0 3 13V8.5A1.5 1.5 0 0 1 4.5 7Z';
</script>

<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		/** The size and colour of the note icon of the same list. */
		class?: ClassValue;
	}

	let { class: className }: Props = $props();
</script>

<!-- Drawn as the Lucide icons beside it. Its name is a label: a <title> would join the link's text. -->
<svg
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="2"
	stroke-linecap="round"
	stroke-linejoin="round"
	role="img"
	aria-label={m.skills_icon()}
	class={className}
	data-testid="skill-icon"
>
	<path d={PUZZLE} />
</svg>
