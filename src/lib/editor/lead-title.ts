import { frontMatterEnd } from './front-matter.ts';

/** The words of a line of markdown without its marks, for a name. */
export function plainWords(markdown: string): string {
	return markdown
		.replace(/!?\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1')
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\*\*|__|==|~~|[*_`]/g, '')
		.trim();
}

/** Letters and digits alone: what a heading and the title made of it have in common. */
export const lettersOf = (text: string) => text.replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Whether a text starts with a `# heading` that has the words of `title`, after the front matter.
 * Only what the reader shows is sure (`leftOutTitle`): this is for a text it has not drawn yet.
 */
export function startsWithTitle(markdown: string, title: string): boolean {
	const text = markdown.replace(/\r\n?/g, '\n');
	const [line] = text
		.slice(frontMatterEnd({ sliceString: (from, to) => text.slice(from, to) }))
		.trimStart()
		.split('\n', 1);
	if (!/^#[ \t]/.test(line)) return false;
	const plain = (words: string) =>
		lettersOf(plainWords(words.replace(/\[\^[^\]]{1,200}\]|&#?\w{1,40};/g, '')));
	return plain(line) === plain(title);
}

/**
 * Whether the reader left the text's first heading out, since it is the title over the note. What
 * it shows says it best: the words of a heading have rules of their own, which `startsWithTitle` only guesses.
 */
export function leftOutTitle(markdown: string, reader: Element): boolean {
	const text = markdown.replace(/\r\n?/g, '\n');
	const lines = text
		.slice(frontMatterEnd({ sliceString: (from, to) => text.slice(from, to) }))
		.split('\n');
	let written = 0;
	for (let i = 0; i < lines.length; i++) {
		if (/^ {0,3}#(?:[ \t]|$)/.test(lines[i])) written++;
		else if (lines[i].trim()) {
			// A heading underlined with `=`.
			if (!/^ {0,3}=+[ \t]*$/.test(lines[i + 1] ?? '')) break;
			written++;
			i++;
		}
	}
	let shown = 0;
	for (let el = reader.firstElementChild; el?.tagName === 'H1'; el = el.nextElementSibling) shown++;
	return shown < written;
}
