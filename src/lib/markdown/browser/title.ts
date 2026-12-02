/**
 * The title a text gives, for a page that shows a version (decision 0151). The render worker
 * loads this part only when a page asks for a title: it holds the note analysis and its YAML
 * reader, which the render does not need.
 */
import type { Heading, Root } from 'mdast';
import { visit, EXIT } from 'unist-util-visit';
import { analyzeNote, parseTree } from '../extract.ts';

/**
 * The title the server's rule gives this text (`analyzeNote`): its front matter `title`, else
 * its first `# heading`, else the file name of `path`. `parsed` is the render's own parse of the
 * text, which finds that heading, so the text is parsed once. The render's parse reads math,
 * highlights and inline footnotes as nodes of their own, which the server's does not, so the
 * heading is read again alone, as the server reads it.
 */
export function noteTitle(content: string, path: string, parsed: Root): string {
	let lead = undefined as Heading | undefined;
	visit(parsed, 'heading', (node) => {
		if (node.depth !== 1) return;
		lead = node;
		return EXIT;
	});
	const { start, end } = lead?.position ?? {};
	const source =
		start?.offset !== undefined && end?.offset !== undefined
			? content.slice(start.offset, end.offset)
			: '';
	return analyzeNote(content, path, parseTree(source)).title;
}
