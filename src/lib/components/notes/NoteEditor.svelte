<!--
@component
Edits a note's markdown in CodeMirror, as the reader shows it: a part shows its markdown while
the cursor is in it (`src/lib/editor/live-preview.ts`, decision 0170). It loads when someone edits.
-->
<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import type { EditorView } from '@codemirror/view';
	import type { ClassValue } from 'svelte/elements';
	import { resolve } from '$app/paths';
	import { Button } from '@ui-sdk/svelte/button';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { announce } from '#lib/components/ui/live.svelte.ts';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import type { NoteContext } from '#lib/markdown/render-data.ts';
	import { rendererWords } from '#lib/markdown/words.ts';
	import { largeNoteKb, noteBytes } from '#lib/notes/limits.ts';
	import { SPLIT_ADVICE } from '#lib/notes/skills.ts';
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		value: string;
		/** Accessible name of the editing area. */
		label: string;
		/** Where the note's links and embeds go; absent for a text without a note around it. */
		context?: NoteContext;
		/**
		 * For a text that starts with the title of its page: what the page shows between that title
		 * and the text. The heading looks like the title then, with this under it.
		 */
		underTitle?: Snippet;
		/** Something on the page opens the front matter, so the text has no line that does. */
		propertiesOutside?: boolean;
		/** The CodeMirror view while it is mounted, for what stands beside the editor. */
		view?: EditorView;
		/** The editor did not load. Without it, the editor says so in its own place. */
		onfail?: () => void;
		class?: ClassValue;
	}

	let {
		value = $bindable(),
		label,
		context,
		underTitle,
		propertiesOutside = false,
		view: shown = $bindable(),
		onfail,
		class: className
	}: Props = $props();

	const adviceHref = `${resolve('/(notebook)/skills/[name]', { name: SPLIT_ADVICE.skill })}#${SPLIT_ADVICE.heading}`;

	/** The editor's own, since a parent that does not bind `view` writes over the prop. */
	let view = $state.raw<EditorView>();
	/** Where the cursor goes in a text put in place; loaded with the editor. */
	let firstPlace: (markdown: string) => number = () => 0;
	let under = $state<HTMLDivElement>();
	let failed = $state(false);
	/** The size of a large note in KB, for the notice; null when the note is not large. */
	let largeKb = $state<number | null>(null);
	let measuring: ReturnType<typeof setTimeout> | undefined;

	/** As CodeMirror has them. A text with others keeps them until someone writes in it. */
	const oneKindOfLineEnd = (text: string) => text.replace(/\r\n?/g, '\n');

	function measure() {
		measuring = undefined;
		const kb = largeNoteKb(noteBytes(value));
		// Read out when the notice appears, and not again each time its number changes.
		if (kb !== null && largeKb === null) announce(m.notes_large({ kb }));
		largeKb = kb;
	}

	/** Measures the text soon, so that fast typing in a long note encodes it at most twice a second. */
	function measureSoon() {
		measuring ??= setTimeout(measure, 500);
	}

	/** Mounts CodeMirror, loaded only when someone edits. It lives as long as its element. */
	function editor(parent: HTMLDivElement) {
		let cancelled = false;
		let created: EditorView | undefined;
		const drawing = new AbortController();

		void (async () => {
			const [{ EditorView, keymap }, { EditorState }, commands, md, preview] = await Promise.all([
				import('@codemirror/view'),
				import('@codemirror/state'),
				import('@codemirror/commands'),
				import('@codemirror/lang-markdown'),
				import('#lib/editor/preview.ts')
			]);
			if (cancelled) return;
			({ firstPlace } = preview);

			const words = rendererWords();
			const links = context?.path === undefined ? null : context.notes.get(context.path)?.links;
			const doc = oneKindOfLineEnd(untrack(() => value));
			created = new EditorView({
				parent,
				state: EditorState.create({
					doc,
					// Past the front matter, so it opens as the reader shows it.
					selection: { anchor: firstPlace(doc) },
					extensions: [
						commands.history(),
						keymap.of([
							...preview.formatKeys,
							...commands.defaultKeymap,
							...commands.historyKeymap
						]),
						md.markdown({ base: md.markdownLanguage, extensions: [preview.obsidianSyntax] }),
						preview.livePreview({
							draw: preview.drawer({
								context,
								words: { words, missingLabel: m.notes_missing_link() },
								diagramError: m.notes_diagram_error(),
								signal: drawing.signal
							}),
							words: {
								properties: propertiesOutside ? undefined : m.notes_properties(),
								task: m.editor_task()
							},
							linkOf: (target) => {
								const found = links?.get(target);
								return found === undefined ? undefined : (found?.href ?? null);
							},
							underTitle: under
						}),
						EditorView.lineWrapping,
						EditorView.contentAttributes.of({
							'aria-label': label,
							'aria-multiline': 'true',
							class: 'prose-note prose'
						}),
						EditorView.updateListener.of((update) => {
							if (!update.docChanged) return;
							value = update.state.doc.toString();
							measureSoon();
						})
					]
				})
			});
			view = shown = created;
			measure();
			// A page may keep the editor out of reach until it has its view.
			await tick();
			if (!cancelled) created.focus();
		})().catch(() => {
			if (cancelled) return;
			failed = true;
			onfail?.();
		});

		return () => {
			cancelled = true;
			drawing.abort();
			clearTimeout(measuring);
			created?.destroy();
			view = shown = undefined;
		};
	}

	// Keep the editor in step when the value is replaced from outside.
	$effect(() => {
		const next = oneKindOfLineEnd(value);
		if (view && view.state.doc.toString() !== next) {
			view.dispatch({
				changes: { from: 0, to: view.state.doc.length, insert: next },
				selection: { anchor: firstPlace(next) }
			});
		}
	});
</script>

<div class={['relative min-h-80', className]}>
	{#if underTitle}
		<!-- The editor takes it from here and puts it under the title. -->
		<div hidden>
			<!-- It takes the focus of a click on it, or keys would go to an editor without a cursor. -->
			<div
				bind:this={under}
				tabindex="-1"
				class="not-prose text-[1.125rem] leading-[1.65] whitespace-normal outline-none"
			>
				{@render underTitle()}
			</div>
		</div>
	{/if}
	<div {@attach editor}></div>
	{#if failed && !onfail}
		<Alert kind="error">
			{m.notes_action_error()}
			{#snippet actions()}
				<Button data-variant="secondary" onclick={() => location.reload()}>
					{m.common_reload()}
				</Button>
			{/snippet}
		</Alert>
	{:else if !view}
		<div class="absolute inset-0 grid place-items-center">
			<Spinner />
		</div>
	{/if}
</div>

<!-- Below the text, so that it never moves the line being typed. The advice opens in another tab:
     the unsaved text stays here. -->
{#if largeKb !== null}
	<Alert data-testid="large-note">
		{m.notes_large({ kb: largeKb })}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() above -->
		<a href={adviceHref} target="_blank" rel="noopener" class="font-semibold text-navy underline">
			{m.notes_large_link()}<span class="sr-only"> {m.notes_new_tab()}</span>
		</a>
		<!-- eslint-enable svelte/no-navigation-without-resolve -->
	</Alert>
{/if}
