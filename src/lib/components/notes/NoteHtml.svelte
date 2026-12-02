<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';
	import { renderMermaidBlocks } from '#lib/markdown/mermaid.ts';

	/**
	 * A note's HTML as the reader shows it, sanitised by the note renderer, on the server or in
	 * the reader's render worker (`NoteBody`).
	 * Mermaid blocks are drawn in the browser once the HTML is on the page.
	 */
	interface Props {
		html: string;
		/** A note (the default), or a legal or docs page of the site, which keeps the site's type. */
		kind?: 'note' | 'page';
		class?: ClassValue;
		'data-testid'?: string;
	}

	let { html, kind = 'note', class: className, ...rest }: Props = $props();

	let element = $state<HTMLElement>();
	const uid = $props.id();
	let hints = 0;
	let sizes: ResizeObserver | undefined;

	/**
	 * A code block, table or diagram wider than the page scrolls sideways; a keyboard reaches it
	 * too. A wide diagram or table also gets a visible line below it that says it scrolls.
	 */
	function markWide(container: HTMLElement) {
		const blocks = container.querySelectorAll<HTMLElement>('pre, .table-scroll, .mermaid-diagram');
		for (const block of blocks) {
			// The box can change width on its own (the notebook's sidebar), so it is watched too.
			sizes?.observe(block);
			const wide = block.scrollWidth > block.clientWidth;
			if (wide) block.tabIndex = 0;
			else block.removeAttribute('tabindex');
			if (block.classList.contains('mermaid-diagram')) {
				markHint(block, wide, 'diagram', m.notes_diagram_wide());
			} else if (block.classList.contains('table-scroll')) {
				markHint(block, wide, 'table', m.notes_table_wide());
			}
		}
	}

	function markHint(block: HTMLElement, wide: boolean, kind: 'diagram' | 'table', text: string) {
		let hint = block.nextElementSibling;
		if (!hint?.classList.contains(`${kind}-hint`)) {
			if (!wide) return;
			hint = document.createElement('p');
			hint.className = `${kind}-hint`;
			hint.id = `${uid}-${kind}-${++hints}`;
			hint.textContent = text;
			block.after(hint);
		}
		hint.toggleAttribute('hidden', !wide);
		block.toggleAttribute('data-wide', wide);
		if (wide) block.setAttribute('aria-describedby', hint.id);
		else block.removeAttribute('aria-describedby');
	}

	$effect(() => {
		const current = html;
		const container = element;
		if (!container || !current.includes('language-mermaid')) return;
		let cancelled = false;
		void renderMermaidBlocks(container, m.notes_diagram_error(), () => cancelled).then(() => {
			if (!cancelled) markWide(container);
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		void html;
		const container = element;
		if (!container) return;
		// A hint that appears or hides changes the note's height. Inside the observer's callback that
		// starts a second resize in the same frame, which the browser reports as a loop error, so
		// the page changes in the next frame.
		let frame = 0;
		const observer = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => markWide(container));
		});
		sizes = observer;
		observer.observe(container);
		markWide(container);
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
			sizes = undefined;
		};
	});
</script>

<div
	bind:this={element}
	class={['prose-note prose', kind === 'page' && 'prose-page', className]}
	{...rest}
>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- sanitised by the renderer's rehype-sanitize -->
	{@html html}
</div>
