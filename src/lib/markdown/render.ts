import { unified, type Plugin } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import { remarkHighlightMark } from 'remark-highlight-mark';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeSlug from 'rehype-slug';
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { refractor } from 'refractor/all';
import { SKIP, visit } from 'unist-util-visit';
import { toString } from 'mdast-util-to-string';
import type { Image, ImageReference, Nodes, PhrasingContent, Root } from 'mdast';
import type { Element, ElementContent, Root as HastRoot } from 'hast';
import { WIKILINK } from './extract.ts';
import { replaceChild } from './note-node.ts';
import {
	CALLOUT_KINDS,
	HEADING_ID_PREFIX,
	ID_PREFIX,
	remarkLineBreaks,
	remarkObsidian,
	remarkObsidianComments,
	remarkObsidianSyntax,
	scopeEmbedded,
	type Embedded,
	type ObsidianOptions
} from './obsidian.ts';

/** A note that an embed (`![[Note]]`) names, read beforehand by the page that renders. */
export interface EmbeddedNote {
	/** Its path as the reader sees it. */
	path: string;
	href: string;
	/** Its text; absent when the page did not read it (too deep, too many): a link then. */
	content?: string;
	/** How the links and embeds written in it resolve, from its own place. */
	resolveLink: (target: string) => string | null;
	embed?: (target: string) => EmbeddedNote | null;
}

/**
 * How deep embeds nest, how many one page shows and how much text they hold in all (each embed
 * counts the whole text of its note, as many times as it is shown); past that an embed is a link.
 */
export const MAX_EMBED_DEPTH = 3;
export const MAX_EMBEDS = 30;
export const MAX_EMBED_CHARS = 256 * 1024;

/**
 * The words the renderer writes, in the reader's language (`rendererWords` in `words.ts`).
 * They come in as plain text, so that the renderer imports no translations and runs as it is
 * in the render worker (decision 0135). `{host}` and `{n}` mark where a value goes.
 */
export interface RendererWords {
	/** An image's placeholder. */
	imageHidden: string;
	/** The link that opens a blocked image, with `{host}`. */
	imageOpen: string;
	/** Read out after that link's words. */
	newTab: string;
	/** The line over a query or Bases block. */
	queryHidden: string;
	/** The heading over the footnotes, for screen readers. */
	footnotes: string;
	/** A footnote's back link, with `{n}`. */
	footnoteBack: string;
}

const NO_WORDS: RendererWords = {
	imageHidden: '',
	imageOpen: '',
	newTab: '',
	queryHidden: '',
	footnotes: '',
	footnoteBack: ''
};

/** `template` with `value` where `{name}` stands. */
function fill(template: string, name: string, value: string): string {
	return template.split(`{${name}}`).join(value);
}

export interface RenderOptions {
	/**
	 * `note` (the default): the notebook's content, with Obsidian's syntax (decision 0131) and
	 * the allowed HTML (decision 0132). `document`: the site's own texts (legal and docs pages,
	 * emails), rendered as they always were.
	 */
	flavour?: 'note' | 'document';
	/** The note's own path, for markdown links relative to its folder. */
	path?: string;
	/** The note an embed names, or null when the reader can open none. Without it, embeds are missing links. */
	embed?: (target: string) => EmbeddedNote | null;
	/** The renderer's own words, in the reader's language. */
	words: RendererWords;
	/** The words over a query or Bases block, instead of `words.queryHidden`. */
	queryLabel?: string;
	/**
	 * Returns the href of the note a wikilink target points to, or null when the reader can open
	 * no such note (missing or hidden from them, never told apart).
	 */
	resolveLink: (target: string) => string | null;
	/** Tooltip on links that lead to no note the reader can open. */
	missingLabel?: string;
	/** The title the page already shows. A leading `# heading` with the same text is left out. */
	title?: string;
	/**
	 * Images in the reader are a short placeholder with their alt text: notes hold no files,
	 * and an image from another site would tell it who reads the note (a tracking pixel in a
	 * shared folder). `keep` leaves them, for emails the company writes.
	 */
	images?: 'placeholder' | 'keep';
	/** The placeholder's words; by default in the language of the request. */
	imageLabel?: string;
	/** The words of the link that opens a blocked image, given its host. */
	imageLinkLabel?: (host: string) => string;
	/** Read out after that link's words: it opens a new tab. */
	newTabLabel?: string;
}

type AttributeRule = NonNullable<SanitizeSchema['attributes']>[string][number];

/** The default rules of a tag, with extra allowed class names merged into its `className` rule. */
function withClasses(tag: string, ...classes: (string | RegExp)[]): AttributeRule[] {
	const rules = defaultSchema.attributes?.[tag] ?? [];
	const existing = rules.find((r) => Array.isArray(r) && r[0] === 'className');
	const others = rules.filter((r) => r !== existing);
	const allowed = Array.isArray(existing) ? existing.slice(1) : [];
	return [...others, ['className', ...allowed, ...classes]];
}

const schema: SanitizeSchema = {
	...defaultSchema,
	attributes: {
		...defaultSchema.attributes,
		// Only the link to a blocked image opens a new tab; markdown cannot set these attributes.
		a: [
			...withClasses('a', 'wikilink', 'image-link'),
			['target', '_blank'],
			['rel', 'noopener', 'noreferrer'],
			['referrerPolicy', 'no-referrer']
		],
		span: [...withClasses('span', 'wikilink-missing', 'image-placeholder', 'sr-only'), 'title'],
		pre: withClasses('pre', /^language-./),
		code: withClasses('code', /^language-./)
	}
};

/** The MathML that KaTeX writes for math (`output: 'mathml'`): no fonts, no styles. */
const MATHML_TAGS = [
	'math',
	'semantics',
	'annotation',
	'mrow',
	'mi',
	'mn',
	'mo',
	'ms',
	'mtext',
	'mspace',
	'msup',
	'msub',
	'msubsup',
	'mfrac',
	'msqrt',
	'mroot',
	'mover',
	'munder',
	'munderover',
	'mtable',
	'mtr',
	'mtd',
	'mlabeledtr',
	'mstyle',
	'mpadded',
	'mphantom',
	'menclose',
	'merror'
];
const MATHML_ATTRIBUTES = [
	'xmlns',
	'display',
	'mathvariant',
	'stretchy',
	'fence',
	'separator',
	'lspace',
	'rspace',
	'minsize',
	'maxsize',
	'accent',
	'accentunder',
	'linethickness',
	'columnalign',
	'rowalign',
	'rowspacing',
	'columnspacing',
	'columnlines',
	'rowlines',
	'voffset',
	'depth',
	'scriptlevel',
	'displaystyle',
	'encoding',
	'notation',
	'movablelimits',
	'symmetric',
	'largeop',
	'mathcolor',
	'mathbackground',
	'form',
	'side',
	'frame',
	'framespacing',
	'equalrows',
	'equalcolumns'
];

const CALLOUT_CLASSES = ['callout', ...CALLOUT_KINDS.map((kind) => `callout-${kind}`)];

/**
 * The note flavour's schema: the document schema, plus the elements the note syntax builds
 * (callouts, embeds, the query box, tags, highlights, math) and the allowed HTML tags
 * (decision 0132). Markdown cannot set any of these classes; the raw HTML a note may hold gets
 * no attributes but `open` on `details` and `title` on `abbr`.
 */
const noteSchema: SanitizeSchema = {
	...schema,
	tagNames: [...(schema.tagNames ?? []), 'u', 'mark', 'small', 'abbr', ...MATHML_TAGS],
	attributes: {
		...schema.attributes,
		span: [
			...withClasses(
				'span',
				'wikilink-missing',
				'image-placeholder',
				'sr-only',
				'note-tag',
				'katex',
				'katex-display',
				'katex-error'
			),
			'title'
		],
		div: [
			...(defaultSchema.attributes?.div ?? []),
			[
				'className',
				...CALLOUT_CLASSES,
				'callout-title',
				'callout-content',
				'note-embed',
				'query-block'
			]
		],
		details: [['className', ...CALLOUT_CLASSES], 'open'],
		summary: [...(defaultSchema.attributes?.summary ?? []), ['className', 'callout-title']],
		p: [['className', 'note-embed-title', 'query-block-label']],
		code: withClasses('code', /^language-./, 'math-inline', 'math-display'),
		...Object.fromEntries(MATHML_TAGS.map((tag) => [tag, MATHML_ATTRIBUTES]))
	}
};

/**
 * A discreet link that opens a blocked image in a new tab, for people who trust its source
 * (decision 0049). Only for absolute http(s) addresses; it sends no referrer and gives the
 * new page no handle on this one. The image itself still never loads in the reader.
 */
function imageLink(url: string | undefined, options: RenderOptions): PhrasingContent | null {
	let parsed: URL;
	try {
		parsed = new URL(url ?? '');
	} catch {
		return null;
	}
	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
	const host = parsed.hostname;
	return {
		type: 'link',
		url: parsed.href,
		children: [
			{
				type: 'text',
				value: options.imageLinkLabel?.(host) ?? fill(options.words.imageOpen, 'host', host)
			},
			{
				type: 'emphasis',
				children: [{ type: 'text', value: ` ${options.newTabLabel ?? options.words.newTab}` }],
				data: { hName: 'span', hProperties: { className: ['sr-only'] } }
			}
		],
		data: {
			hProperties: {
				className: ['image-link'],
				target: '_blank',
				rel: ['noopener', 'noreferrer'],
				referrerPolicy: 'no-referrer'
			}
		}
	};
}

function isImage(node: Nodes): node is Image | ImageReference {
	return node.type === 'image' || node.type === 'imageReference';
}

/**
 * Drops the front matter block and hides images. In a document it also turns
 * `[[target#heading|alias]]` into links; a note's links are `remarkObsidian`'s.
 */
const remarkNoteSyntax: Plugin<[RenderOptions], Root> = (options) => (tree) => {
	tree.children = tree.children.filter((node) => node.type !== 'yaml');
	const first = tree.children[0];
	if (
		options.title !== undefined &&
		first?.type === 'heading' &&
		first.depth === 1 &&
		toString(first).trim() === options.title
	) {
		tree.children.shift();
	}

	if (options.images !== 'keep') {
		const label = options.imageLabel ?? options.words.imageHidden;
		const definitions = new Map<string, string>();
		visit(tree, 'definition', (node) => {
			definitions.set(node.identifier.toLowerCase(), node.url);
		});
		const hide = (node: Image | ImageReference): PhrasingContent[] => {
			const alt = (node.alt ?? '').trim();
			const placeholder: PhrasingContent = {
				type: 'emphasis',
				children: [{ type: 'text', value: alt ? `${label}: ${alt}` : label }],
				data: {
					hName: 'span',
					hProperties: { className: ['image-placeholder'], title: label }
				}
			};
			const url = node.type === 'image' ? node.url : definitions.get(node.identifier.toLowerCase());
			const link = imageLink(url, options);
			return link ? [placeholder, { type: 'text', value: ' ' }, link] : [placeholder];
		};
		// Each parent's children are rebuilt once, however many images it holds.
		visit(tree, (node) => {
			if (!('children' in node) || !node.children.some(isImage)) return;
			const children: Nodes[] = [];
			for (const child of node.children as Nodes[]) {
				if (!isImage(child)) children.push(child);
				else for (const part of hide(child)) children.push(part);
			}
			node.children = children as never;
		});
	}

	if (options.flavour !== 'document') return;
	visit(tree, 'text', (node, index, parent) => {
		if (
			!parent ||
			index === undefined ||
			parent.type === 'link' ||
			parent.type === 'linkReference'
		) {
			return;
		}
		const value = node.value;
		const parts: PhrasingContent[] = [];
		let last = 0;
		for (const match of value.matchAll(WIKILINK)) {
			const start = match.index;
			if (start > last) parts.push({ type: 'text', value: value.slice(last, start) });
			const target = match[1].trim();
			const heading = match[2]?.trim();
			const alias = match[3]?.trim();
			const label = alias || (heading ? `${target} › ${heading}` : target);
			const href = options.resolveLink(target);
			if (href) {
				parts.push({
					type: 'link',
					url: href,
					children: [{ type: 'text', value: label }],
					data: { hProperties: { className: ['wikilink'] } }
				});
			} else {
				parts.push({
					type: 'emphasis',
					children: [{ type: 'text', value: label }],
					data: {
						hName: 'span',
						hProperties: { className: ['wikilink-missing'], title: options.missingLabel ?? '' }
					}
				});
			}
			last = start + match[0].length;
		}
		if (parts.length === 0) return;
		if (last < value.length) parts.push({ type: 'text', value: value.slice(last) });
		replaceChild(parent, index, parts);
		return [SKIP, index + parts.length];
	});
};

/**
 * A task item's checkbox gets its item's words as its label: the checkbox and the text after
 * it, up to a nested list, go inside a `<label>`. Runs after the sanitiser, on its output.
 */
const rehypeTaskLabels: Plugin<[], HastRoot> = () => (tree) => {
	visit(tree, 'element', (node) => {
		const index = node.children.findIndex(
			(child) =>
				child.type === 'element' &&
				child.tagName === 'input' &&
				child.properties.type === 'checkbox'
		);
		if (index === -1) return;
		let end = index + 1;
		while (end < node.children.length) {
			const child = node.children[end];
			if (child.type === 'element' && ['ul', 'ol', 'p'].includes(child.tagName)) break;
			end++;
		}
		const label: Element = {
			type: 'element',
			tagName: 'label',
			properties: {},
			children: node.children.slice(index, end)
		};
		node.children.splice(index, end - index, label);
		return SKIP;
	});
};

/**
 * Every table sits in a `div.table-scroll`: the div is the box that scrolls sideways when the
 * table is wider than the column, so the table itself stays a table and fills the column when
 * it is narrower (a table that scrolls on its own keeps only its content's width). Runs after
 * the sanitiser, on its output.
 */
const rehypeTableScroll: Plugin<[], HastRoot> = () => (tree) => {
	visit(tree, 'element', (node, index, parent) => {
		if (node.tagName !== 'table' || !parent || index === undefined) return;
		const box: Element = {
			type: 'element',
			tagName: 'div',
			properties: { className: ['table-scroll'] },
			children: [node]
		};
		parent.children.splice(index, 1, box);
		return SKIP;
	});
};

/**
 * A link to a part of the same page (`#heading`, a footnote) points at the id the sanitiser
 * gave that part: every id gets `user-content-` in front, so that a note cannot clobber the
 * page's own names. Runs after the sanitiser, on its output.
 */
const rehypeFragmentLinks: Plugin<[{ footnotesOnly?: boolean }?], HastRoot> =
	({ footnotesOnly = false } = {}) =>
	(tree) => {
		visit(tree, 'element', (node) => {
			const href = node.properties.href;
			if (node.tagName !== 'a' || typeof href !== 'string' || !href.startsWith('#')) return;
			// A document's own `#` links stay as written; only its footnotes are ours.
			const footnote =
				'dataFootnoteRef' in node.properties || 'dataFootnoteBackref' in node.properties;
			if (footnotesOnly && !footnote) return;
			if (href.length > 1 && !href.startsWith(`#${ID_PREFIX}`)) {
				node.properties.href = `#${ID_PREFIX}${href.slice(1)}`;
			}
		});
	};

/**
 * The words of the footnotes: the heading over them, read by screen readers only, and the
 * label of each back link (`1`, or `1-2` for the second reference to the same footnote, as
 * remark-rehype numbers them).
 */
function footnoteLabels(words: RendererWords) {
	return {
		footnoteLabel: words.footnotes,
		footnoteBackLabel: (reference: number, rereference: number) =>
			fill(words.footnoteBack, 'n', `${reference + 1}${rereference > 1 ? `-${rereference}` : ''}`)
	};
}

/**
 * Code blocks with a language Prism knows get its highlighting, as in Obsidian (refractor is
 * Prism for unified): spans with `token` classes, coloured by the reader's styles. Mermaid
 * stays text for the browser to draw. Runs after the sanitiser, on its output: it reads only
 * the block's text and adds spans of its own.
 */
const rehypePrism: Plugin<[], HastRoot> = () => (tree) => {
	visit(tree, 'element', (node, _index, parent) => {
		if (node.tagName !== 'code' || parent?.type !== 'element' || parent.tagName !== 'pre') return;
		const className = Array.isArray(node.properties.className) ? node.properties.className : [];
		const language = className
			.map(String)
			.find((c) => c.startsWith('language-'))
			?.slice('language-'.length);
		if (!language || language === 'mermaid' || !refractor.registered(language)) return;
		const text = node.children.map((child) => (child.type === 'text' ? child.value : '')).join('');
		node.children = refractor.highlight(text, language).children as ElementContent[];
		return SKIP;
	});
};

interface EmbedState {
	depth: number;
	/** The notes being shown, outermost first: one of them again is a loop. */
	stack: string[];
	shown: { count: number; chars: number };
	/**
	 * Each embedded note's tree, made once per page and place in the stack, and cloned for each
	 * use, with what the embeds inside it added to `shown`: a use charges that too.
	 */
	trees: Map<string, { tree: Root; count: number; chars: number }>;
}

function obsidianOptions(options: RenderOptions, state: EmbedState): ObsidianOptions {
	return {
		resolveLink: options.resolveLink,
		path: options.path,
		missingLabel: options.missingLabel,
		queryLabel: options.queryLabel ?? options.words.queryHidden,
		embed: (target): Embedded | null => {
			const note = options.embed?.(target) ?? null;
			if (!note) return null;
			if (
				note.content === undefined ||
				state.stack.includes(note.path) ||
				state.depth >= MAX_EMBED_DEPTH ||
				state.shown.count >= MAX_EMBEDS ||
				state.shown.chars + note.content.length > MAX_EMBED_CHARS
			) {
				return { href: note.href };
			}
			const shown = state.shown;
			// What a note holds depends on where it stands (its own embeds, loops, depth).
			const key = JSON.stringify([...state.stack, note.path]);
			let made = state.trees.get(key);
			// With the embeds inside it, a copy may no longer fit: the note is made again, and
			// the embeds that do not fit become links.
			if (
				made &&
				(shown.count + 1 + made.count > MAX_EMBEDS ||
					shown.chars + note.content.length + made.chars > MAX_EMBED_CHARS)
			) {
				made = undefined;
			}
			const id = ++shown.count;
			shown.chars += note.content.length;
			if (made) {
				shown.count += made.count;
				shown.chars += made.chars;
			} else {
				const before = { count: shown.count, chars: shown.chars };
				made = {
					tree: noteTree(
						note.content,
						{
							...options,
							title: undefined,
							path: note.path,
							resolveLink: note.resolveLink,
							embed: note.embed
						},
						{ ...state, depth: state.depth + 1, stack: [...state.stack, note.path] }
					),
					count: shown.count - before.count,
					chars: shown.chars - before.chars
				};
				state.trees.set(key, made);
			}
			const tree = structuredClone(made.tree);
			scopeEmbedded(tree, `embed-${id}-`);
			return { href: note.href, tree };
		}
	};
}

/** The markdown side of a note: parsed, with Obsidian's syntax turned into what the reader shows. */
function remarkNote(options: RenderOptions, state: EmbedState) {
	return unified()
		.use(remarkParse)
		.use(remarkGfm)
		.use(remarkFrontmatter, ['yaml'])
		.use(remarkHighlightMark)
		.use(remarkObsidianSyntax)
		.use(remarkObsidianComments)
		.use(remarkNoteSyntax, options)
		.use(remarkObsidian, obsidianOptions(options, state))
		.use(remarkLineBreaks);
}

function noteTree(content: string, options: RenderOptions, state: EmbedState): Root {
	const processor = remarkNote(options, state);
	return processor.runSync(processor.parse(content), content);
}

function firstState(path: string | undefined): EmbedState {
	return { depth: 0, stack: path ? [path] : [], shown: { count: 0, chars: 0 }, trees: new Map() };
}

/**
 * Renders note markdown to sanitised HTML. Mermaid blocks stay as `code.language-mermaid`.
 * A document (`flavour: 'document'`) goes through the pipeline the site's texts always had.
 */
export function renderNote(content: string, options: RenderOptions): string {
	if (options.flavour === 'document') {
		const file = unified()
			.use(remarkParse)
			.use(remarkGfm)
			.use(remarkFrontmatter, ['yaml'])
			.use(remarkNoteSyntax, options)
			// Ids get their prefix once, from the sanitiser (issue #62).
			.use(remarkRehype, { clobberPrefix: '', ...footnoteLabels(options.words) })
			.use(rehypeSanitize, schema)
			.use(rehypeFragmentLinks, { footnotesOnly: true })
			.use(rehypeTaskLabels)
			.use(rehypeTableScroll)
			.use(rehypeStringify)
			.processSync(content);
		return String(file);
	}
	const file = remarkNote(options, firstState(options.path))
		// Ids get their prefix once, from the sanitiser (issue #62).
		.use(remarkRehype, { clobberPrefix: '', ...footnoteLabels(options.words) })
		.use(rehypeKatex, { output: 'mathml', strict: 'ignore' })
		.use(rehypeSlug, { prefix: HEADING_ID_PREFIX })
		.use(rehypeSanitize, noteSchema)
		.use(rehypeFragmentLinks)
		.use(rehypePrism)
		.use(rehypeTaskLabels)
		.use(rehypeTableScroll)
		.use(rehypeStringify)
		.processSync(content);
	return String(file);
}

/**
 * The link and embed targets a note's text names, as the renderer will ask for them (markdown
 * links once per place they may point to), so a page can resolve them all before rendering.
 */
export function noteLinkTargets(
	content: string,
	path?: string
): { links: string[]; embeds: string[] } {
	const links = new Set<string>();
	const embeds = new Set<string>();
	noteTree(
		content,
		{
			path,
			// The words do not change which targets a note names.
			words: NO_WORDS,
			resolveLink: (target) => {
				links.add(target);
				return null;
			},
			embed: (target) => {
				embeds.add(target);
				return null;
			}
		},
		firstState(path)
	);
	return { links: [...links], embeds: [...embeds] };
}
