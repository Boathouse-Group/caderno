<!--
@component
The star that marks or unmarks a note as a favourite, on a card of the Home page. A form post
to `?/favourite`, so it works without scripts; with them `use:enhance` reloads the page's data.
Its frame is the same in both states: the star is filled navy when on, an outline when off.
-->
<script lang="ts">
	import type { Attachment } from 'svelte/attachments';
	import { bindHold } from '@ui-sdk/core';
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import Star from '@lucide/svelte/icons/star';
	import { enhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import { noteName } from '#lib/notes/tree.ts';

	interface Props {
		/** The note's path as the person sees it (`@<mount>/…` in a shared folder). */
		path: string;
		favourite: boolean;
		class?: string;
	}

	let { path, favourite, class: className }: Props = $props();

	// Named with the note, since a page holds one star per card.
	const label = $derived(m.notes_favourite_note({ name: noteName(path) }));
	let tip = $state(false);

	// Touch screens have no hover: a long press shows the name without pressing the star.
	const hold: Attachment<HTMLElement> = (el) =>
		bindHold(el, {
			keys: [],
			onPress: ({ input }) => input === 'touch' || input === 'pen',
			onHold: () => {
				tip = true;
			}
		});
</script>

<form method="POST" action="?/favourite" use:enhance class={className}>
	<input type="hidden" name="path" value={path} />
	<input type="hidden" name="value" value={favourite ? 'false' : 'true'} />
	<Tooltip type="label" bind:open={tip}>
		<TooltipTrigger
			aria-label={label}
			data-variant="ghost"
			data-size="icon"
			data-toggle="icon"
			data-testid="favourite-toggle"
		>
			{#snippet render({ props })}
				<button {...props} type="submit" aria-pressed={favourite} {@attach hold}>
					<Star aria-hidden="true" class="text-navy" fill={favourite ? 'currentColor' : 'none'} />
				</button>
			{/snippet}
		</TooltipTrigger>
		<TooltipContent side="bottom">{label}</TooltipContent>
	</Tooltip>
</form>
