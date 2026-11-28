<script lang="ts">
	import type { MessagePart } from '#lib/paraglide/runtime.js';
	import { glue, segments, tilt } from './highlight.ts';

	interface Props {
		/** A message's parts (`m.key.parts()`), or a plain message. */
		text: string | readonly MessagePart[];
	}

	let { text }: Props = $props();

	const plain = $derived(segments(text));
	const sentence = $derived(plain.map((run) => run.text).join(''));
	const runs = $derived(glue(plain));
	/** Each run's place among the marks, for its tilt. */
	const order = $derived(runs.map((run, i) => runs.slice(0, i).filter((r) => r.mark).length));
</script>

<!--
	Highlighter marks: a block of sun (the person's) or sky (the assistant's) behind ink text,
	6 px corners, a slight tilt. Each mark is one inline block, which a line never breaks: its
	words move to the next line together, and wrap inside only on a screen narrower than the
	words themselves, where a non-breaking mark would scroll the page sideways. The punctuation
	right after a mark stays on its line (no line starts with ", no mesmo").
	Browsers add a space around an inline block when they compute an accessible name ("long
	conversation ."), so screen readers get the plain sentence and the marked copy is hidden.
	The marked copy is kept on one line, without formatting, because any space between its tags
	would show on the page.
-->
<span class="sr-only">{sentence}</span>
<!-- prettier-ignore -->
<span aria-hidden="true">{#each runs as run, i (i)}{#if run.mark}<span class="whitespace-nowrap"><span class={['inline-block rounded-tag px-[0.14em] whitespace-normal text-ink', run.mark === 'sun' ? 'bg-sun' : 'bg-sky', tilt(sentence, order[i])]} data-testid="highlight" data-mark={run.mark}>{run.text}</span>{run.tail}</span>{:else}{run.text}{/if}{/each}</span>
