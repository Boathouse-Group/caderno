<!--
@component
The size of a note's text while reading (decision 0126): "Smaller text", "Bigger text" and
"Default text size", icon buttons in a group of their own for a note's action row. Without
scripts they post to `/note-size`, which takes one step from the cookie and comes back; with
them the size changes in place and the page writes the cookie. A hidden status says each new
size to screen readers. The page draws `data-note-size` around the note's content.
-->
<script lang="ts">
	import type { Component } from 'svelte';
	import type { Attachment } from 'svelte/attachments';
	import { bindHold } from '@ui-sdk/core';
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import AArrowDown from '@lucide/svelte/icons/a-arrow-down';
	import AArrowUp from '@lucide/svelte/icons/a-arrow-up';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import {
		DEFAULT_NOTE_SIZE,
		NOTE_SIZES,
		noteSizeCookie,
		noteSizePercent,
		noteSizeStep,
		stepNoteSize,
		type NoteSize,
		type NoteSizeStep
	} from '#lib/notes/note-size.ts';

	interface Props {
		/** The size on screen, from the cookie the server read; the buttons change it. */
		size: NoteSize;
	}

	let { size = $bindable() }: Props = $props();

	const formId = $props.id();

	/** Each button a step, unavailable at the end it would go past. */
	const steps = $derived([
		{
			step: 'smaller' as const,
			label: m.notes_text_smaller(),
			icon: AArrowDown,
			off: size === NOTE_SIZES[0]
		},
		{
			step: 'bigger' as const,
			label: m.notes_text_bigger(),
			icon: AArrowUp,
			off: size === NOTE_SIZES[NOTE_SIZES.length - 1]
		},
		{
			step: 'reset' as const,
			label: m.notes_text_reset(),
			icon: RotateCcw,
			off: size === DEFAULT_NOTE_SIZE
		}
	] satisfies { step: NoteSizeStep; label: string; icon: Component; off: boolean }[]);

	/** Tooltips shown by a long press: touch screens have no hover. */
	let tips = $state<Record<string, boolean>>({});

	function holdForName(step: NoteSizeStep): Attachment<HTMLElement> {
		return (el) =>
			bindHold(el, {
				keys: [],
				onPress: ({ input }) => input === 'touch' || input === 'pen',
				onHold: () => {
					tips[step] = true;
				}
			});
	}

	function onSubmit(event: SubmitEvent) {
		// With scripts the text changes in place; the form posts only before or without them.
		event.preventDefault();
		const step = noteSizeStep((event.submitter as HTMLButtonElement | null)?.value);
		if (!step) return;
		size = stepNoteSize(size, step);
		document.cookie = noteSizeCookie(size, location.protocol === 'https:');
	}
</script>

<!-- Eight action buttons fill a 390 px phone, so this group goes to a second line there. -->
<div
	role="group"
	aria-label={m.notes_text_size()}
	class="flex items-center sm:gap-1"
	data-testid="note-size"
>
	{#each steps as item (item.step)}
		<Tooltip type="label" bind:open={tips[item.step]}>
			<TooltipTrigger
				aria-label={item.label}
				data-variant="ghost"
				data-size="icon"
				data-testid="note-size-{item.step}"
			>
				{#snippet render({ props })}
					<!-- At an end the button stays in reach, so the focus is never lost. -->
					<button
						{...props}
						type="submit"
						form={formId}
						name="step"
						value={item.step}
						aria-disabled={item.off || undefined}
						data-disabled={item.off || undefined}
						{@attach holdForName(item.step)}
					>
						<item.icon aria-hidden="true" class="text-navy" />
					</button>
				{/snippet}
			</TooltipTrigger>
			<TooltipContent side="bottom">{item.label}</TooltipContent>
		</Tooltip>
	{/each}
	<span role="status" class="sr-only" data-testid="note-size-status">
		{m.notes_text_size_status({ percent: noteSizePercent(size) })}
	</span>
</div>
<!-- With scripts it changes only this page, so it never holds the notebook view's checks. -->
<form
	id={formId}
	method="POST"
	action={resolve('/note-size')}
	onsubmit={onSubmit}
	hidden
	data-in-place
>
	<input type="hidden" name="back" value={`${page.url.pathname}${page.url.search}`} />
</form>
