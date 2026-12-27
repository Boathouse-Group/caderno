/** As far as a closing line is looked for: the most a note can have. */
const FARTHEST = 256 * 1024;

/** Where the front matter ends: the end of its closing line, or 0 for a note without one. */
export function frontMatterEnd(text: {
	sliceString: (from: number, to?: number) => string;
}): number {
	if (text.sliceString(0, 3) !== '---') return 0;
	return (
		/^---[ \t]*\n(?:[^\n]*\n)*?---[ \t]*(?=\n|$)/.exec(text.sliceString(0, FARTHEST))?.[0].length ??
		0
	);
}

/** Whether a text of any line ends starts with front matter that is closed. */
export function hasFrontMatter(markdown: string): boolean {
	if (!markdown.startsWith('---')) return false;
	const start = markdown.slice(0, FARTHEST).replace(/\r\n?/g, '\n');
	return frontMatterEnd({ sliceString: (from, to) => start.slice(from, to) }) > 0;
}
