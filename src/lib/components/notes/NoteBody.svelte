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
	import { failedRenders, renderedHtml, renderKey } from '#lib/notes/rendered-html.ts';
	import NoteHtml from './NoteHtml.svelte';
	import NoteLoading from './NoteLoading.svelte';

	/**
	 * A note rendered in the reader's browser (decision 0150), from what the server sent for this
	 * reader. The loading state covers this body, and only the body: from the start of a
	 * navigation to a note page, over the note on screen, and from the first page of the new note
	 * until its first HTML is in place (or, with no navigation, from the first page of a first load,
	 * a reload or a note put in place again). A page without JavaScript shows the note as plain
	 * text. A render past its time limit, or one that fails, shows the note as plain text under the
	 * notice and is reported once per page view; the tab remembers the input, so it shows the
	 * plain text at once when the page shows it again. When a part did not load and a newer release
	 * is deployed, the page reloads once, never while the editor is open. A new text or context
	 * renders again behind the HTML on screen, which the loading state covers when the render is
	 * slow; an input the tab rendered a moment ago shows its HTML at once.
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
		/**
		 * The note's path, when the page wants the title the text gives: the render then also
		 * gives it to `ontitle`, as the server's parse of a write would.
		 */
		titleOf?: string;
		ontitle?: (title: string) => void;
		/** Each time HTML is in place on the page: the first render, a new text, the plain text. */
		onplaced?: () => void;
		'data-testid'?: string;
	}

	let {
		content,
		render,
		limits = {},
		quiet = false,
		titleOf,
		ontitle,
		onplaced,
		...rest
	}: Props = $props();

	const arrival = useNoteArrival();
	/** This note's turn in `arrival`. */
	const self = {};
	const plain = $derived(plainNoteHtml(content));
	/** The tab's key for the render input; only read in the browser. */
	const key = $derived(render ? renderKey({ content, ...render, titleOf }) : null);
	/** What the tab already knows of the input: its render, or the plain text for one that failed. */
	function known(input: string): { html: string; title?: string } | null {
		if (!failedRenders.has(input)) return renderedHtml.get(input);
		const title = failedRenders.titleOf(input);
		return { html: plain, ...(title !== undefined && { title }) };
	}
	/**
	 * The note's HTML once rendered, or its plain text when it could not be rendered; null until
	 * the first render ends.
	 */
	let html = $state.raw<string | null>(
		untrack(() => (!render ? plain : browser && key ? (known(key)?.html ?? null) : null))
	);
	/** The HTML on screen is of an earlier text, and the render of the new one is in flight. */
	let stale = $state(false);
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
	/**
	 * The loading state covers the body from the start of a navigation to a note page, and while
	 * a new text renders behind the HTML on screen. It shows only past the delay, so a quick
	 * render never covers anything.
	 */
	const loading = $derived(
		!quiet && (html === null || stale || ((arrival?.pending ?? false) && !arrivedWithHtml))
	);
	// An open editor hides the body, so the wait says nothing to screen readers.
	$effect(() => {
		arrival?.setQuiet(self, quiet);
	});
	/** The page view this note last reported a problem in (`NoteArrival.view`). */
	let reportedIn: number | null = null;

	/** The HTML is in place: the wait ends, and the scroll of the navigation happens. */
	function place(next: string, title?: string) {
		html = next;
		stale = false;
		if (title !== undefined) untrack(() => ontitle)?.(title);
		void tick().then(async () => {
			// What the page adds for this HTML can make it taller, so it goes in before the scroll.
			if (onplaced) {
				onplaced();
				await tick();
			}
			arrival?.placed(self);
		});
	}

	/** A render that did not end with HTML: one report per page view, never the path or text. */
	function report(result: Extract<BrowserRenderResult, { phase: unknown }>) {
		const view = arrival?.view ?? 0;
		if (reportedIn === view) return;
		reportedIn = view;
		void reportRenderProblem({
			status: result.status,
			phase: result.phase,
			size: sizeBucket(content.length),
			...('error' in result && result.error && { error: result.error })
		});
	}

	// Tracks the render key only: a page-data reload with an equal input gives a new `render` object
	// and keeps the render in flight.
	$effect(() => {
		if (!key) {
			place(plain);
			return;
		}
		const kept = known(key);
		if (kept !== null) {
			place(kept.html, kept.title);
			return;
		}
		const input = untrack(
			() => render && { content, context: render.context, words: render.words, titleOf }
		);
		if (!input) return;
		const options = untrack(() => limits);
		// The HTML on screen is of an earlier text: the wait begins, and the delay counts from here.
		if (untrack(() => html) !== null) {
			stale = true;
			arrival?.wait(self);
		}
		const controller = new AbortController();
		void renderInBrowser(input, { ...options, signal: controller.signal }).then(async (result) => {
			if (result.status === 'aborted') return;
			if (result.status === 'rendered') {
				const { html: rendered, title } = result;
				renderedHtml.set(key, { html: rendered, ...(title !== undefined && { title }) });
				renderedHere();
				place(rendered, title);
				return;
			}
			// The title the worker read before the render ended stays with the plain text.
			failedRenders.add(key, result.title);
			// A part of an older release that is gone: the new release renders the note. Not while
			// the editor is open, whose unsaved text a reload would drop.
			if (result.phase === 'load' && !quiet && (await reloadPageIfOutdated(() => !quiet))) return;
			report(result);
			if (controller.signal.aborted) return;
			place(plain, result.title);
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
