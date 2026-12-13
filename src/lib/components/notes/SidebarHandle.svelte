<!--
@component
The handle that changes the width of the notes sidebar: a focusable separator with its value, in
the gap beside the sidebar's panel, which must be positioned. A drag or the arrow keys change the
width, Home and End take it to its limits, and Escape during a drag puts it back. `onsettle` runs
at the end of a drag and after each key, to keep the width.

ui-sdk's Resizable keeps each panel as a share of its group, so a saved width would change with
the window; only its drag (`bindDrag`) is used here.
-->
<script lang="ts">
	import { bindDrag } from '@ui-sdk/core';
	import { onDestroy } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { clampSidebarWidth, SIDEBAR_WIDTH } from '#lib/notes/sidebar.ts';

	interface Props {
		/** The sidebar's width (see `SIDEBAR_WIDTH`). */
		width: number;
		/** The id of the panel it resizes. */
		controls: string;
		onsettle?: (width: number) => void;
	}

	let { width = $bindable(), controls, onsettle }: Props = $props();

	let dragging = $state(false);
	let stop: (() => void) | undefined;
	onDestroy(() => stop?.());

	function onpointerdown(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (event.button !== 0 || !event.isPrimary || dragging) return;
		const from = width;
		// The width counts 16 to a rem, whatever the browser's text size.
		const scale = 16 / parseFloat(getComputedStyle(document.documentElement).fontSize);
		dragging = true;
		stop = bindDrag(event.currentTarget, event, {
			cancelOnEscape: true,
			onMove: ({ x }) => {
				width = clampSidebarWidth(from + (x - event.clientX) * scale);
			},
			onEnd: (_, canceled) => {
				dragging = false;
				if (canceled) width = from;
				else if (width !== from) onsettle?.(width);
			}
		});
	}

	function onkeydown(event: KeyboardEvent) {
		// With a modifier the keys belong to the browser (Alt+Left goes back).
		if (dragging || event.ctrlKey || event.metaKey || event.altKey) return;
		const to = {
			ArrowLeft: width - SIDEBAR_WIDTH.step,
			ArrowRight: width + SIDEBAR_WIDTH.step,
			Home: SIDEBAR_WIDTH.min,
			End: SIDEBAR_WIDTH.max
		}[event.key];
		if (to === undefined) return;
		event.preventDefault();
		const next = clampSidebarWidth(to);
		if (next === width) return;
		width = next;
		onsettle?.(width);
	}
</script>

<!-- A focusable separator is a control (the ARIA window splitter). -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
	role="separator"
	tabindex="0"
	aria-label={m.notes_sidebar_width()}
	aria-controls={controls}
	aria-orientation="vertical"
	aria-valuemin={SIDEBAR_WIDTH.min}
	aria-valuemax={SIDEBAR_WIDTH.max}
	aria-valuenow={width}
	aria-valuetext={m.notes_sidebar_width_value({ px: width })}
	data-dragging={dragging || undefined}
	data-testid="sidebar-handle"
	class="group absolute inset-y-0 left-full hidden w-6 cursor-ew-resize touch-pan-y rounded-control -outline-offset-2 select-none lg:block pointer-coarse:w-11 noscript:hidden"
	{onpointerdown}
	{onkeydown}
>
	<span
		aria-hidden="true"
		class="absolute top-1/2 left-1/2 h-10 w-0.5 -translate-1/2 rounded-tag bg-ink-muted group-hover:bg-navy group-focus-visible:bg-navy group-data-dragging:bg-navy"
	></span>
</div>
