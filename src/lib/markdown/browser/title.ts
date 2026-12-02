/**
 * The title a text gives, for a page that shows a version (decision 0151). The render worker
 * loads this part only when a page asks for a title: it holds the note analysis and its YAML
 * reader, which the render does not need.
 */
import { analyzeNote } from '../extract.ts';

/**
 * The title the server's parse of a write gives this text (`analyzeNote`): its front matter
 * `title`, else its first `# heading`, else the file name of `path`.
 */
export function noteTitle(content: string, path: string): string {
	return analyzeNote(content, path).title;
}
