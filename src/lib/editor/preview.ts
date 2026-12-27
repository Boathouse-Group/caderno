/** All of the editor's own code, so that a page loads it in one piece when someone edits. */
import './editor.css';
import { Text } from '@codemirror/state';
import { frontMatterEnd } from './front-matter.ts';

export { drawer } from './draw.ts';
export { formatKeys } from './format-keys.ts';
export { livePreview } from './live-preview.ts';
export { obsidianSyntax } from './syntax.ts';

/** A line that opens a block of code or a formula, which goes in the line under it. */
const FENCE = /^(?:`{3,}|~{3,}|\$\$)[^\n]*\n(?=[^])/;
/** The marks at the start of a line, out of sight when the editor opens. */
const OPENING =
	/^(?:[ \t]*(?:#{1,6}[ \t]+|>[ \t]?|(?:[-*+]|\d+[.)])[ \t]+))*(?:\[[^\]\n]\][ \t]+|\[![^\]\n]+\][-+]?[ \t]*)?/;

/**
 * Where the cursor starts: the first words after the front matter. Past the marks of their line,
 * so that what is typed does not go before a `# ` nobody sees.
 */
export function firstPlace(markdown: string): number {
	const text = markdown.replace(/\r\n?/g, '\n');
	const end = frontMatterEnd(Text.of(text.split('\n')));
	const next = /\S/.exec(text.slice(end));
	if (!next) return end === 0 ? 0 : Math.min(end + 1, text.length);
	const first = end + next.index;
	const fence = FENCE.exec(text.slice(first));
	if (fence) return first + fence[0].length;
	const line = text.slice(first).split('\n', 1)[0];
	return first + (OPENING.exec(line)?.[0].length ?? 0);
}
