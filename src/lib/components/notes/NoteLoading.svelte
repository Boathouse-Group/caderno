<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { MARK, MARK_LINE_VIEWBOX } from '#lib/brand.ts';
	import { announce, clearAnnouncement } from '#lib/components/ui/live.svelte.ts';
	import { NOTE_LOADING_DELAY } from '#lib/notes/loading.ts';
	import { useNoteArrival } from '#lib/notes/arrival.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * The region of a note that is on its way: while `loading`, its content is busy for screen
	 * readers, and past the delay the drawn logo and a line of text show over it. The content stays
	 * in the layout, invisible and inert, so the page keeps its height and its scroll position while
	 * the logo stays in view. Screen readers hear the line once for the wait: from the live region,
	 * or, when the focus was in the content, from the loading state that takes the focus (it has the
	 * line as its name, and the visible line is hidden from them).
	 *
	 * The delay counts from `since` (a `performance.now()` time) when the wait began before this
	 * component did, so a loading state that passes to a new component shows at once. Inside a
	 * `NoteArrival` the arrival holds the line, so it is read out once for the wait however many
	 * loading states it passes through; on its own, this component reads the line out itself, and
	 * takes it back when it goes.
	 */
	interface Props {
		loading: boolean;
		delay?: number;
		/** When the wait began; by default, when `loading` turned on. */
		since?: number | null;
		children: Snippet;
	}

	let { loading, delay = NOTE_LOADING_DELAY, since = null, children }: Props = $props();

	const arrival = useNoteArrival();
	/**
	 * The page runs in a browser. The loading attributes wait for it: the HTML from the server
	 * holds the note as plain text for a page without JavaScript, and nothing there would clear
	 * a busy mark.
	 */
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});
	let waited = $state(false);
	const shown = $derived(loading && waited);
	let content = $state<HTMLElement>();
	let loader = $state<HTMLElement>();

	$effect(() => {
		if (!loading) return;
		const from = untrack(() => since) ?? performance.now();
		const show = () => {
			// An inert page drops the focus on the body, so the loading state takes it.
			const focused = content?.contains(document.activeElement) ?? false;
			waited = true;
			if (focused) {
				void tick().then(() => {
					if (!shown) return;
					loader?.focus({ preventScroll: true });
					arrival?.spoken();
				});
			} else if (!arrival) {
				announce(m.notes_loading());
			}
		};
		const left = delay - (performance.now() - from);
		const timer = left > 0 ? setTimeout(show, left) : undefined;
		if (!timer) untrack(show);
		return () => {
			clearTimeout(timer);
			waited = false;
			if (!arrival) clearAnnouncement(m.notes_loading());
		};
	});
</script>

<div class="region" data-testid="note-loading-region">
	{#if shown}
		<div class="overlay">
			<div
				bind:this={loader}
				role="group"
				aria-label={m.notes_loading()}
				tabindex="-1"
				class="loader flex flex-col items-center gap-4 py-16 text-ink-muted outline-none"
				data-testid="note-loading"
			>
				<svg
					aria-hidden="true"
					viewBox={MARK_LINE_VIEWBOX}
					fill="none"
					stroke-width={MARK.strokeWidth}
					stroke-linecap="round"
					stroke-linejoin="round"
					class="h-12 w-24"
				>
					<path d={MARK.hand} pathLength="1" class="hand stroke-navy" />
					<path d={MARK.steps} pathLength="1" class="steps stroke-sky" />
				</svg>
				<p aria-hidden="true">{m.notes_loading()}</p>
			</div>
		</div>
	{/if}
	<div
		bind:this={content}
		class="content"
		inert={shown}
		aria-busy={mounted ? loading : undefined}
		data-testid="note-loading-content"
	>
		{@render children()}
	</div>
</div>

<style>
	.region {
		position: relative;
	}

	/* Reduced motion gives every element a transition of 0.01 ms. `opacity` does not inherit, so
	   only this box can fade, and it has no transition; `visibility` inherits, and every element
	   under it would stay hidden for one frame after the loading state goes. */
	.content {
		transition-property: none;
	}

	/* The old page keeps its place in the layout, so the document keeps its height and SvelteKit
	   reads the scroll of the history entry right. `inert` takes it out of the accessibility tree
	   and off the pointer and the keyboard. */
	.content[inert] {
		opacity: 0;
	}

	/* As tall as the page it covers, so the logo can follow the scroll inside it. */
	.overlay {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.loader {
		position: sticky;
		top: 0;
	}

	/* With reduced motion the logo stands still, drawn whole. */
	.hand,
	.steps {
		stroke-dasharray: 1 1;
		stroke-dashoffset: 0;
	}

	/* The hand draws itself, then the steps, then both wipe away from the start. */
	@media (prefers-reduced-motion: no-preference) {
		.hand {
			animation: draw-hand 2s var(--page-transition-ease, ease) infinite;
		}

		.steps {
			animation: draw-steps 2s var(--page-transition-ease, ease) infinite;
		}
	}

	@keyframes draw-hand {
		0% {
			stroke-dashoffset: 1;
		}
		40%,
		80% {
			stroke-dashoffset: 0;
		}
		100% {
			stroke-dashoffset: -1;
		}
	}

	@keyframes draw-steps {
		0%,
		40% {
			stroke-dashoffset: 1;
		}
		65%,
		80% {
			stroke-dashoffset: 0;
		}
		100% {
			stroke-dashoffset: -1;
		}
	}
</style>
