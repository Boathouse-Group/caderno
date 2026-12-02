<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { browser } from '$app/env';
	import {
		renderInBrowser,
		type BrowserRenderOptions,
		type BrowserRenderResult
	} from '#lib/markdown/browser/render-in-browser.ts';
	import type { NoteContext, RenderWords } from '#lib/markdown/render-data.ts';
	import { useNoteArrival } from '#lib/notes/arrival.svelte.ts';
	import { plainNoteHtml } from '#lib/notes/plain-note.ts';
	import {
		reloadPageIfOutdated,
		renderedHere,
		reportRenderProblem,
		sizeBucket
	} from '#lib/notes/render-problem.ts';
	import { renderedHtml, renderKey } from '#lib/notes/rendered-html.ts';
	import NoteHtml from './NoteHtml.svelte';
	import NoteLoading from './NoteLoading.svelte';

	/**
	 * A note rendered in the reader's browser (decision 0150), from what the server sent for this
	 * reader. The loading state covers this body, and only the body: from the start of a
	 * navigation to a note page, over the note on screen, and from the first page of the new note
	 * until its first HTML is in place (or, with no navigation, from the first page of a first load,
	 * a reload or a note put in place again). A page without JavaScript shows the note as plain
	 * text. A render past its time limit, or one that fails, shows the note as plain text under the
	 * notice and is reported once per page view; when a part did not load and a newer release is
	 * deployed, the page reloads once. A new text or context renders again behind the HTML on
	 * screen, and an input the tab rendered a moment ago shows its HTML at once.
	 */
	interface Props {
		/** The note's markdown. */
		content: string;
		/** What the browser renders it from; null: the server chose plain text. */
		render: { context: NoteContext; words: RenderWords } | null;
		/** The render's limits; the server's by default. */
		limits?: Omit<BrowserRenderOptions, 'signal'>;
		/** The body is out of sight (the editor is open): it shows no loading state of its own. */
		quiet?: boolean;
		'data-testid'?: string;
	}

	let { content, render, limits = {}, quiet = false, ...rest }: Props = $props();

	const arrival = useNoteArrival();
	/** This note's turn in `arrival`. */
	const self = {};
	const plain = $derived(plainNoteHtml(content));
	/** The tab's key for the render input; only read in the browser. */
	const key = $derived(render ? renderKey({ content, ...render }) : null);
	/**
	 * The note's HTML once rendered, or its plain text when it could not be rendered; null until
	 * the first render ends.
	 */
	let html = $state.raw<string | null>(
		untrack(() => (!render ? plain : browser && key ? renderedHtml.get(key) : null))
	);
	untrack(() => {
		if (html === null) arrival?.wait(self);
	});
	/**
	 * This body came in with its HTML during a navigation that is still pending (SvelteKit clears
	 * it a frame later): that navigation has ended for it, so it does not cover finished HTML.
	 */
	let arrivedWithHtml = $state(untrack(() => html !== null && (arrival?.pending ?? false)));
	$effect(() => {
		if (!arrival?.pending) arrivedWithHtml = false;
	});
	/** The loading state covers the body from the start of a navigation to a note page. */
	const loading = $derived(
		!quiet && (html === null || ((arrival?.pending ?? false) && !arrivedWithHtml))
	);
	/** The page view this note last reported a problem in (`NoteArrival.view`). */
	let reportedIn: number | null = null;

	/** The HTML is in place: the wait ends, and the scroll of the navigation happens. */
	function place(next: string) {
		html = next;
		void tick().then(() => arrival?.placed(self));
	}

	/** A render that did not end with HTML: one report per page view, never the path or text. */
	function report(result: Extract<BrowserRenderResult, { phase: unknown }>) {
		const view = arrival?.view ?? 0;
		if (reportedIn === view) return;
		reportedIn = view;
		void reportRenderProblem({
			status: result.status,
			phase: result.phase,
			size: sizeBucket(content.length)
		});
	}

	// Tracks the render key only: a page-data reload with an equal input gives a new `render` object
	// and keeps the render in flight.
	$effect(() => {
		if (!key) {
			place(plain);
			return;
		}
		const kept = renderedHtml.get(key);
		if (kept !== null) {
			place(kept);
			return;
		}
		const input = untrack(
			() => render && { content, context: render.context, words: render.words }
		);
		if (!input) return;
		const options = untrack(() => limits);
		const controller = new AbortController();
		void renderInBrowser(input, { ...options, signal: controller.signal }).then(async (result) => {
			if (result.status === 'aborted') return;
			if (result.status === 'rendered') {
				renderedHtml.set(key, result.html);
				renderedHere();
				place(result.html);
				return;
			}
			report(result);
			// A part of an older release that is gone: the new release renders the note.
			if (result.phase === 'load' && (await reloadPageIfOutdated())) return;
			if (controller.signal.aborted) return;
			place(plain);
		});
		return () => controller.abort();
	});

	$effect(() => () => arrival?.left(self));
</script>

<NoteLoading {loading} since={arrival?.since}>
	<!-- Without JavaScript the note shows as plain text; with it, the loading state shows instead.
	     `flow-root` keeps the margin of the note's last block inside its box, as a flex item did. -->
	<NoteHtml
		html={html ?? `<noscript>${plain}</noscript>`}
		class={['flow-root', html === null && 'min-h-48']}
		{...rest}
	/>
</NoteLoading>
