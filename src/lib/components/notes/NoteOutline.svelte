<!--
@component
The outline of a note (decision 0171): a round button that stays in the bottom corner of the note
while the page scrolls, and opens a list of the note's headings. Choosing one goes to it and closes
the list; the heading in view is marked. It works on the note as the reader shows it and, while
`editor` is set, on the markdown being edited. It goes last inside the note's box, which it never
leaves. A note with fewer than two headings has no button, and neither has a page without scripts.
-->
<script lang="ts">
	import { tick } from 'svelte';
	import type { EditorView } from '@codemirror/view';
	import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@ui-sdk/svelte/popover';
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import TableOfContents from '@lucide/svelte/icons/table-of-contents';
	import { holdForTooltip } from '#lib/components/ui/hold-for-tooltip.ts';
	import {
		MIN_OUTLINE_HEADINGS,
		outlineLevels,
		reachedHeading,
		readerHeadings,
		type ReaderHeading,
		type TextHeading
	} from '#lib/notes/outline.ts';
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		/** The element that holds the note's HTML. */
		reader: HTMLElement | undefined;
		/** Goes up each time new HTML is in place in `reader`. */
		placed: number;
		/** The open editor and its text; null while reading. */
		editor?: { view: EditorView | undefined; text: string } | null;
	}

	let { reader, placed, editor = null }: Props = $props();

	/** Deeper headings stay at this indent, so their words keep room on a phone. */
	const MAX_LEVEL = 4;

	let open = $state(false);
	/** Shown by a long press: touch screens have no hover. */
	let tip = $state(false);
	let box = $state<HTMLElement>();
	let list = $state<HTMLElement>();
	let inReader = $state.raw<ReaderHeading[]>([]);
	let inText = $state.raw<TextHeading[]>([]);
	/** The heading in view when the list opened; -1 above the first one. */
	let current = $state(-1);
	/** Where the focus goes when the list closes after a choice: the heading, not the button. */
	let chosen: HTMLElement | null = null;

	const editing = $derived(editor !== null);
	const headings = $derived<(ReaderHeading | TextHeading)[]>(editing ? inText : inReader);
	const levels = $derived(outlineLevels(headings));

	const editorOutline = () => import('#lib/notes/editor-outline.ts');

	$effect(() => {
		void placed;
		inReader = reader ? readerHeadings(reader) : [];
	});

	// The list goes away with its button, and does not open by itself when they are back.
	$effect(() => {
		if (headings.length < MIN_OUTLINE_HEADINGS) open = false;
	});

	// Read again a moment after the typing stops: a long note takes some milliseconds to parse.
	let read = false;
	$effect(() => {
		const text = editor?.text;
		if (text === undefined) {
			read = false;
			return;
		}
		let cancelled = false;
		const readText = async () => {
			const { textHeadings } = await editorOutline();
			if (cancelled) return;
			read = true;
			inText = textHeadings(text);
		};
		const timer = setTimeout(() => void readText(), read ? 300 : 0);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	});

	function onOpenChange(next: boolean) {
		if (next) void markCurrent();
	}

	async function markCurrent() {
		chosen = null;
		if (editor) {
			const { reachedLine } = await editorOutline();
			current = editor?.view ? reachedLine(editor.view, inText) : -1;
		} else {
			current = reachedHeading(inReader);
		}
		await tick();
		list?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center', behavior: 'instant' });
	}

	function toHeading({ id }: ReaderHeading) {
		const heading = document.getElementById(id);
		// It takes the focus this once, so the next Tab goes on from it.
		if (heading) {
			heading.tabIndex = -1;
			heading.addEventListener('blur', () => heading.removeAttribute('tabindex'), { once: true });
		}
		chosen = heading;
		open = false;
	}

	async function toLine({ line }: TextHeading) {
		open = false;
		const { goToLine } = await editorOutline();
		if (editor?.view) goToLine(editor.view, line);
	}

	const row = (i: number) =>
		[
			'block w-full rounded-control py-2.5 pr-3 text-left text-base leading-6 wrap-anywhere hover:bg-wash sm:py-2 sm:text-button',
			'focus-visible:[outline-offset:-2px]',
			i === current ? 'bg-selection font-semibold text-ink' : levels[i] > 0 && 'text-ink-soft'
		] as const;
	const indent = (i: number) => `${0.75 + Math.min(levels[i], MAX_LEVEL)}rem`;
</script>

{#if headings.length >= MIN_OUTLINE_HEADINGS}
	<div bind:this={box} class="sticky bottom-4 z-10 self-end sm:bottom-6 print:hidden">
		<Popover bind:open {onOpenChange}>
			<Tooltip type="label" bind:open={tip}>
				<TooltipTrigger aria-label={m.notes_outline()}>
					{#snippet render({ props })}
						<PopoverTrigger
							{...props}
							data-variant="secondary"
							data-size="icon"
							data-testid="note-outline"
							class="relative size-10 min-h-10 cursor-pointer rounded-full text-navy shadow-card data-open:bg-wash max-sm:after:absolute max-sm:after:-inset-1 sm:size-12"
							{@attach holdForTooltip(() => {
								tip = true;
							})}
						>
							<TableOfContents aria-hidden="true" />
						</PopoverTrigger>
					{/snippet}
				</TooltipTrigger>
				<TooltipContent side="left">{m.notes_outline()}</TooltipContent>
			</Tooltip>
			<PopoverContent
				side="top"
				align="end"
				sideOffset={8}
				initialFocus={() => list?.querySelector<HTMLElement>('[aria-current]') ?? null}
				finalFocus={() => chosen ?? box?.querySelector('button')}
				data-testid="note-outline-list"
			>
				<PopoverTitle class="px-4.5 pt-3.5 pb-1.5 font-sans text-base font-semibold">
					{m.notes_outline()}
				</PopoverTitle>
				<ul bind:this={list} class="min-h-0 overflow-y-auto overscroll-contain p-1.5 pt-0">
					{#each headings as heading, i (i)}
						<li>
							{#if 'id' in heading}
								<a
									href="#{encodeURIComponent(heading.id)}"
									class={row(i)}
									style:padding-left={indent(i)}
									aria-current={i === current ? 'location' : undefined}
									onclick={() => toHeading(heading)}
								>
									{heading.text}
								</a>
							{:else}
								<button
									type="button"
									class={row(i)}
									style:padding-left={indent(i)}
									aria-current={i === current ? 'location' : undefined}
									onclick={() => toLine(heading)}
								>
									{heading.text}
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			</PopoverContent>
		</Popover>
	</div>
{/if}
