import type { MessagePart } from '#lib/paraglide/runtime.js';

/**
 * The highlighter marks of the homepage's titles. A message marks its words with Paraglide's
 * markup, `{#sun}Tu{/sun}` for what belongs to the person and `{#sky}teu assistente{/sky}` for
 * what belongs to the assistant; `m.key()` gives the plain sentence and `m.key.parts()` the
 * parts read here. Only text is ever rendered, never markup from a message.
 */
export type HighlightMark = 'sun' | 'sky';

export interface Segment {
	text: string;
	mark: HighlightMark | null;
}

const MARKS: readonly string[] = ['sun', 'sky'];

function isMark(name: string): name is HighlightMark {
	return MARKS.includes(name);
}

/**
 * The text of a message in runs, each plain or inside one mark. Unknown markup is dropped and
 * its words stay plain; nested marks take the innermost; a plain string is one plain run.
 */
export function segments(message: string | readonly MessagePart[]): Segment[] {
	const parts: readonly MessagePart[] =
		typeof message === 'string' ? [{ type: 'text', value: message }] : message;
	const out: Segment[] = [];
	const open: HighlightMark[] = [];
	for (const part of parts) {
		if (part.type === 'text') {
			const mark = open.at(-1) ?? null;
			const last = out.at(-1);
			if (last && last.mark === mark) last.text += part.value;
			else out.push({ text: part.value, mark });
		} else if (part.type === 'markup-start' && isMark(part.name)) {
			open.push(part.name);
		} else if (part.type === 'markup-end' && isMark(part.name)) {
			const at = open.lastIndexOf(part.name);
			if (at >= 0) open.splice(at, 1);
		}
	}
	return out.filter((segment) => segment.text !== '');
}

export interface Run extends Segment {
	/** Punctuation right after a mark, kept on the mark's line ("teu assistente,"). */
	tail: string;
}

const LEADING_PUNCTUATION = /^[.,;:!?…)»"'’”]+/u;

/**
 * The runs to render: the punctuation that follows a mark moves out of the next plain run into
 * the mark's `tail`, so a line never starts with ", no mesmo".
 */
export function glue(runs: readonly Segment[]): Run[] {
	const out: Run[] = runs.map((run) => ({ ...run, tail: '' }));
	for (let i = 0; i < out.length - 1; i++) {
		const next = out[i + 1];
		if (!out[i].mark || next.mark) continue;
		const punctuation = LEADING_PUNCTUATION.exec(next.text)?.[0] ?? '';
		out[i].tail = punctuation;
		next.text = next.text.slice(punctuation.length);
	}
	return out.filter((run) => run.text !== '' || run.tail !== '');
}

/**
 * The tilts of a mark, between -2 and 1 degrees, as Tailwind classes, in an order where two
 * neighbours mostly lean opposite ways.
 */
export const TILTS = [
	'-rotate-1',
	'rotate-1',
	'-rotate-2',
	'rotate-[0.5deg]',
	'-rotate-[1.5deg]',
	'-rotate-[0.5deg]'
] as const;

/**
 * The tilt of the `index`-th mark of a sentence: it differs between sentences, the marks of one
 * sentence follow each other in `TILTS`, and the same sentence always gets the same tilts.
 */
export function tilt(sentence: string, index: number): (typeof TILTS)[number] {
	let hash = 7;
	for (const char of sentence) hash = (hash * 33 + (char.codePointAt(0) ?? 0)) >>> 0;
	return TILTS[(hash + index) % TILTS.length];
}
