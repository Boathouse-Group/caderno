<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';
	import { renderMermaidBlocks } from '#lib/markdown/mermaid.ts';
	import { watchWideBlocks } from '#lib/markdown/wide-blocks.ts';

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
	let wideBlocks: ReturnType<typeof watchWideBlocks> | undefined;

	$effect(() => {
		const current = html;
		const container = element;
		if (!container || !current.includes('language-mermaid')) return;
		let cancelled = false;
		void renderMermaidBlocks(container, m.notes_diagram_error(), () => cancelled).then(() => {
			if (!cancelled) wideBlocks?.mark();
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		void html;
		const container = element;
		if (!container) return;
		const watch = watchWideBlocks(container);
		wideBlocks = watch;
		return () => {
			watch.stop();
			wideBlocks = undefined;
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
