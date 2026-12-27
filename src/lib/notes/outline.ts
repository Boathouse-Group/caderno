/** The outline of a note on screen: its headings, where each one is and which one is in view. */

export interface OutlineHeading {
	/** 1 to 6, as written. */
	depth: number;
	text: string;
}

/** A heading of the note as the reader shows it. */
export interface ReaderHeading extends OutlineHeading {
	id: string;
}

/** A heading of the note's markdown, while it is edited. */
export interface TextHeading extends OutlineHeading {
	/** 1-based. */
	line: number;
}

/** A note with fewer headings has no outline: there is nowhere to go. */
export const MIN_OUTLINE_HEADINGS = 2;

/** Where a link leaves a heading below the top of the window: `scroll-margin-top` in theme.css. */
export const HEADING_TOP_REM = 6;

/** 1rem in px: the reader may have a larger text in the browser's settings. */
export const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

/** How far below the top of the window a heading counts as reached, with room for rounding. */
export const reachedPx = () => (HEADING_TOP_REM + 1) * rem();

/** The words of a heading on the page, without its footnote marks; a formula is its source. */
function headingText(heading: Element): string {
	const copy = heading.cloneNode(true) as Element;
	for (const hidden of copy.querySelectorAll('.sr-only, sup:has([data-footnote-ref])')) {
		hidden.remove();
	}
	// The page draws a formula from MathML, whose own text would read `1/2` as `12`.
	for (const formula of copy.querySelectorAll('.katex')) {
		formula.replaceWith(formula.querySelector('annotation')?.textContent ?? '');
	}
	return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * The headings of a rendered note, in order. The headings of an embedded note belong to that note,
 * and the one over the footnotes is only for screen readers, so both stay out.
 */
export function readerHeadings(reader: Element): ReaderHeading[] {
	return [...reader.querySelectorAll('h1, h2, h3, h4, h5, h6')]
		.filter((h) => h.id && !h.classList.contains('sr-only') && !h.closest('.note-embed'))
		.map((h) => ({ id: h.id, depth: Number(h.tagName[1]), text: headingText(h) }))
		.filter((h) => h.text !== '');
}

/** The index of the last heading the reader has reached, or -1 above the first one. */
export function reachedHeading(headings: ReaderHeading[]): number {
	const reached = reachedPx();
	return headings.findLastIndex(({ id }) => {
		const top = document.getElementById(id)?.getBoundingClientRect().top;
		return top !== undefined && top <= reached;
	});
}

/**
 * How far each heading is indented: how many of the headings above it hold it. A level the note
 * skips (a `####` right under a `##`) and one it never uses (no `#`) take no space.
 */
export function outlineLevels(headings: OutlineHeading[]): number[] {
	const open: number[] = [];
	return headings.map(({ depth }) => {
		while (open.length > 0 && open[open.length - 1] >= depth) open.pop();
		open.push(depth);
		return open.length - 1;
	});
}
