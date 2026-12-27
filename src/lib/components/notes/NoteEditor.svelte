<script lang="ts">
	import { untrack } from 'svelte';
	import type { EditorView } from '@codemirror/view';
	import type { ClassValue } from 'svelte/elements';
	import { resolve } from '$app/paths';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { announce } from '#lib/components/ui/live.svelte.ts';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import { largeNoteKb, noteBytes } from '#lib/notes/limits.ts';
	import { SPLIT_ADVICE } from '#lib/notes/skills.ts';
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		value: string;
		/** Accessible name of the editing area. */
		label: string;
		class?: ClassValue;
		/** The CodeMirror view while it is mounted, for the note's outline. */
		view?: EditorView;
	}

	let { value = $bindable(), label, class: className, view: shown = $bindable() }: Props = $props();

	const adviceHref = `${resolve('/(notebook)/skills/[name]', { name: SPLIT_ADVICE.skill })}#${SPLIT_ADVICE.heading}`;

	// The editor's own, apart from the prop: without `bind:`, new props would empty that one.
	let view = $state<EditorView>();
	/** The size of a large note in KB, for the notice; null when the note is not large. */
	let largeKb = $state<number | null>(null);
	let measuring: ReturnType<typeof setTimeout> | undefined;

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

		void (async () => {
			const [{ EditorView, keymap }, { EditorState }, commands, md, language] = await Promise.all([
				import('@codemirror/view'),
				import('@codemirror/state'),
				import('@codemirror/commands'),
				import('@codemirror/lang-markdown'),
				import('@codemirror/language')
			]);
			if (cancelled) return;

			const theme = EditorView.theme({
				'&': {
					// Close to the reader's 19 to 20 px; monospace letters are wider at the same size.
					fontSize: '1.1875rem',
					color: 'var(--color-ink)',
					backgroundColor: 'var(--color-surface)'
				},
				'&.cm-focused': { outline: 'none' },
				'.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.75' },
				'.cm-content': { padding: '1.25rem 0', caretColor: 'var(--color-navy)' },
				'.cm-line': { padding: '0 1.25rem' },
				'.cm-cursor, .cm-dropCursor': {
					borderLeftColor: 'var(--color-navy)',
					borderLeftWidth: '2px'
				},
				'&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
					backgroundColor: 'var(--color-sky)'
				},
				'.cm-activeLine': { backgroundColor: 'var(--color-wash)' }
			});

			created = new EditorView({
				parent,
				state: EditorState.create({
					doc: untrack(() => value),
					extensions: [
						commands.history(),
						keymap.of([...commands.defaultKeymap, ...commands.historyKeymap]),
						language.indentOnInput(),
						language.syntaxHighlighting(language.defaultHighlightStyle, { fallback: true }),
						md.markdown(),
						EditorView.lineWrapping,
						EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true' }),
						EditorView.updateListener.of((update) => {
							if (!update.docChanged) return;
							value = update.state.doc.toString();
							measureSoon();
						}),
						theme
					]
				})
			});
			view = shown = created;
			created.focus();
			measure();
		})();

		return () => {
			cancelled = true;
			clearTimeout(measuring);
			created?.destroy();
			view = shown = undefined;
		};
	}

	// Keep the editor in step when the value is replaced from outside.
	$effect(() => {
		const next = value;
		if (view && view.state.doc.toString() !== next) {
			view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: next } });
		}
	});
</script>

<div
	class={[
		'relative min-h-80 overflow-hidden rounded-card border border-ink-muted bg-surface',
		'focus-within:[outline:var(--focus-ring)] focus-within:[outline-offset:var(--focus-offset)]',
		className
	]}
>
	<div {@attach editor}></div>
	{#if !view}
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
