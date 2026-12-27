import { unified, type Plugin } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import { remarkHighlightMark } from 'remark-highlight-mark';
import remarkRehype, { defaultHandlers, type Options as RemarkRehypeOptions } from 'remark-rehype';
import type rehypeKatex from 'rehype-katex';
import GithubSlugger from 'github-slugger';
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { SKIP, visit } from './visit.ts';
import { toString } from 'mdast-util-to-string';
import type { FootnoteReference, Image, ImageReference, Nodes, PhrasingContent, Root } from 'mdast';
import type { Element, ElementContent, Root as HastRoot, RootContent as HastContent } from 'hast';
import { WIKILINK } from './link-syntax.ts';
import { replaceChild } from './note-node.ts';
import { remarkLinearInline } from './linear-inline.ts';
import {
	CALLOUT_KINDS,
	HEADING_ID_PREFIX,
	ID_PREFIX,
	remarkLineBreaks,
	linkTargetParts,
	linkTargets,
	remarkObsidianBlocks,
	remarkObsidianComments,
	remarkObsidianLinks,
	remarkObsidianSyntax,
	scopeEmbedded,
	type Embedded,
	type ObsidianOptions,
	type TargetParts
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

/**
 * What draws math and colours code: rehype-katex and Prism (refractor). The server passes both
 * as they are (`render.ts`); the browser's render worker loads them when a note needs them
 * (decision 0149). Every other step of the renderer is this module's own.
 */
export interface RenderEngines {
	katex: typeof rehypeKatex;
	prism: {
		registered(language: string): boolean;
		highlight(value: string, language: string): HastRoot;
	};
}

let engines: RenderEngines | undefined;

/**
 * Makes what refractor's instance reads from its languages answer only for the registered
 * ones. Prism's Markdown looks the language of an inner fence up there, and a name such as
 * `constructor` would find a member of `Object.prototype`. Prism's own object keeps its
 * prototype: its helpers use `hasOwnProperty` on it.
 */
export function onlyRegisteredLanguages<T extends object>(refractor: { languages: T }): void {
	refractor.languages = new Proxy(refractor.languages, {
		get: (target, key, receiver) =>
			Object.hasOwn(target, key) ? (Reflect.get(target, key, receiver) as unknown) : undefined
	});
}

/** Sets the engines every later render uses. */
export function useEngines(next: RenderEngines): void {
	engines = next;
}

function currentEngines(): RenderEngines {
	if (!engines) throw new Error('The renderer has no engines: import render.ts');
	return engines;
}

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
	/** Read out after the words of a link that opens a new tab. */
	newTabLabel?: string;
	/**
	 * The origin of the page that shows the note: an absolute link to it stays in the tab, as a
	 * link between notes does. Without it, every link with a host of its own opens a new tab.
	 */
	origin?: string;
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
		// For the link to a blocked image; markdown cannot set these attributes. A note's links to
		// other sites get theirs after the sanitiser (`rehypeExternalLinks`).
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

/** Stands for the page's own origin when the caller names none: no real link has it. */
const NO_ORIGIN = 'http://caderno.invalid';

/** Whether `href` leads to another site: an http(s) address whose origin is not the page's. */
function leavesTheSite(href: string, origin: string): boolean {
	let url: URL;
	try {
		url = new URL(href, origin);
	} catch {
		return false;
	}
	return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin;
}

/** Whether `node` is a link or holds one, as an image inside a link does (its "Open image"). */
function holdsLink(node: ElementContent): boolean {
	return node.type === 'element' && (node.tagName === 'a' || node.children.some(holdsLink));
}

/**
 * A note's links to other sites open a new tab, so the notebook stays where it was (decision
 * 0169), and say so to screen readers. Links between notes, to a part of the page and to other
 * apps (`mailto:`) stay as they are. Runs after the sanitiser, on its output.
 */
const rehypeExternalLinks: Plugin<[RenderOptions], HastRoot> = (options) => (tree) => {
	const origin = options.origin ?? NO_ORIGIN;
	const label = ` ${options.newTabLabel ?? options.words.newTab}`;
	visit(tree, 'element', (node) => {
		const { href, target } = node.properties;
		if (node.tagName !== 'a' || typeof href !== 'string' || target) return;
		if (!leavesTheSite(href, origin)) return;
		node.properties.target = '_blank';
		node.properties.rel = ['noopener'];
		// The browser ends a link where another one starts, so the words go before that.
		const inner = node.children.findIndex(holdsLink);
		node.children.splice(inner < 0 ? node.children.length : inner, 0, {
			type: 'element',
			tagName: 'span',
			properties: { className: ['sr-only'] },
			children: [{ type: 'text', value: label }]
		});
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
 * The footnotes of a note in the order they are first referenced, as mdast-util-to-hast keeps
 * them (`footnoteOrder`), and the place of each, kept as they are added.
 */
class FootnoteOrder extends Array<string> {
	readonly #at = new Map<string, number>();

	override push(...ids: string[]): number {
		for (const id of ids) {
			if (!this.#at.has(id)) this.#at.set(id, this.length);
			super.push(id);
		}
		return this.length;
	}

	override indexOf(id: string): number {
		return this.#at.get(id) ?? -1;
	}
}

type Handlers = NonNullable<RemarkRehypeOptions['handlers']>;

/** remark-rehype's footnote references, with the footnotes' order in a `FootnoteOrder`. */
export const footnoteReference: NonNullable<Handlers['footnoteReference']> = (state, node) => {
	if (!(state.footnoteOrder instanceof FootnoteOrder)) {
		const order = new FootnoteOrder();
		order.push(...state.footnoteOrder);
		state.footnoteOrder = order;
	}
	return defaultHandlers.footnoteReference(state, node as FootnoteReference);
};

/**
 * The classes of `$…$` and `$$…$$`. A ` ```math ` block has only `language-math`: it stays a
 * code block, as in Obsidian.
 */
const MATH_CLASSES = ['math-display', 'math-inline'];

function hasMathClass(node: Element): boolean {
	const className = node.properties.className;
	return Array.isArray(className) && MATH_CLASSES.some((c) => className.includes(c));
}

/**
 * How many formulas a page draws, its embedded notes included. Each costs about 50 to 60
 * characters of text and adds 185 bytes of MathML or more; past this, a formula shows its
 * source as code.
 */
export const MAX_FORMULAS = 2000;

/**
 * rehype-katex (MathML), given each math element alone in a root of its own, then put back in
 * its place: the library's walk of the whole page is slow, and KaTeX reads only the element (a
 * `pre` for a math block). The library replaces a `pre` whose `code` is math, so the `pre` goes.
 */
const rehypeMath: Plugin<[], HastRoot> = () => {
	const katex = currentEngines().katex({ output: 'mathml', strict: 'ignore' }) as (
		tree: HastRoot,
		file: unknown
	) => void;
	return (tree, file) => {
		let formulas = 0;
		visit(tree, 'element', (node, index, parent) => {
			if (!parent || index === undefined) return;
			const isMath =
				hasMathClass(node) ||
				(node.tagName === 'pre' &&
					node.children.some(
						(c) => c.type === 'element' && c.tagName === 'code' && hasMathClass(c)
					));
			if (!isMath) return;
			if (++formulas > MAX_FORMULAS) return SKIP;
			const root: HastRoot = { type: 'root', children: [node] };
			katex(root, file);
			parent.children.splice(index, 1, ...(root.children as ElementContent[]));
			return SKIP;
		});
	};
};

/** The text of a hast node, as hast-util-to-string reads it. */
function hastText(node: HastRoot | HastContent): string {
	if (node.type === 'text') return node.value;
	return 'children' in node ? (node.children as HastContent[]).map(hastText).join('') : '';
}

/**
 * rehype-slug with `HEADING_ID_PREFIX`, on the renderer's walk: a heading without an id gets
 * the GitHub slug of its text, numbered when it repeats.
 */
const rehypeHeadingIds: Plugin<[], HastRoot> = () => (tree) => {
	const slugs = new GithubSlugger();
	visit(tree, 'element', (node) => {
		if (/^h[1-6]$/i.test(node.tagName) && !node.properties.id) {
			node.properties.id = HEADING_ID_PREFIX + slugs.slug(hastText(node));
		}
	});
};

/**
 * Code blocks with a language Prism knows get its highlighting, as in Obsidian (refractor is
 * Prism for unified): spans with `token` classes, coloured by the reader's styles. Mermaid
 * stays text for the browser to draw. Runs after the sanitiser, on its output: it reads only
 * the block's text and adds spans of its own.
 */
const rehypePrism: Plugin<[], HastRoot> = () => (tree) => {
	const refractor = currentEngines().prism;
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

/**
 * A note parsed, with the syntax that needs no other note turned into what the reader shows.
 * With `readTitle`, the title is read from this parse, before the passes change the tree, and
 * set on `options.title` for the pass that leaves the leading heading out.
 */
function prepareTree(content: string, options: RenderOptions, readTitle?: TitleReader): Root {
	const processor = unified()
		.use(remarkParse)
		.use(remarkGfm)
		.use(remarkFrontmatter, ['yaml'])
		.use(remarkHighlightMark)
		.use(remarkObsidianSyntax)
		.use(remarkLinearInline)
		.use(remarkObsidianComments)
		.use(remarkNoteSyntax, options)
		.use(remarkObsidianBlocks, { queryLabel: options.queryLabel ?? options.words.queryHidden });
	const parsed = processor.parse(content);
	// The note pass reads `options.title` when it runs, after this line.
	if (readTitle) options.title = readTitle(parsed);
	return processor.runSync(parsed, content);
}

/**
 * The trees `noteRenderNeeds` (or `noteLinkTargets`) prepared, for the render that follows on
 * this thread, the browser's render worker: so a render parses each of its notes once. Each is taken by the render that uses it,
 * and the note's render drops the rest. They hold at most the text of a note and its embeds;
 * a render that finds no tree prepares its own, with the same result.
 */
const prepared = new Map<string, { tree: Root; chars: number }>();
let preparedChars = 0;
const MAX_PREPARED_CHARS = 2 * MAX_EMBED_CHARS;

/** What a prepared tree depends on, or null when an option cannot be part of a key. */
function preparedKey(content: string, options: RenderOptions): string | null {
	if (options.imageLinkLabel) return null;
	const w = options.words;
	return `${JSON.stringify([
		options.path ?? null,
		options.title ?? null,
		options.images ?? null,
		options.imageLabel ?? null,
		options.newTabLabel ?? null,
		options.queryLabel ?? null,
		w.imageHidden,
		w.imageOpen,
		w.newTab,
		w.queryHidden,
		w.footnotes,
		w.footnoteBack
	])}\n${content}`;
}

function dropPrepared(): void {
	prepared.clear();
	preparedChars = 0;
}

/** Drops the oldest prepared trees until `chars` more fit. */
function makeRoom(chars: number): void {
	for (const [key, entry] of prepared) {
		if (preparedChars + chars <= MAX_PREPARED_CHARS) return;
		prepared.delete(key);
		preparedChars -= entry.chars;
	}
}

/** The tree a targets pass prepared for this note and options, taken out of the store. */
function takePrepared(content: string, options: RenderOptions): Root | undefined {
	const key = preparedKey(content, options);
	const entry = key === null ? undefined : prepared.get(key);
	if (!entry || key === null) return undefined;
	prepared.delete(key);
	preparedChars -= entry.chars;
	return entry.tree;
}

/** The markdown side of a note: its prepared tree, with its embeds, links and tags. */
function noteTree(content: string, options: RenderOptions, state: EmbedState): Root {
	const tree = takePrepared(content, options) ?? prepareTree(content, options);
	return unified()
		.use(remarkObsidianLinks, obsidianOptions(options, state))
		.use(remarkLineBreaks)
		.runSync(tree) as Root;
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
	try {
		let tree = takePrepared(content, options);
		if (!tree) {
			// Trees of other pages: freed before this note is parsed.
			dropPrepared();
			tree = prepareTree(content, options);
		}
		const processor = unified()
			.use(remarkObsidianLinks, obsidianOptions(options, firstState(options.path)))
			.use(remarkLineBreaks)
			// Ids get their prefix once, from the sanitiser (issue #62).
			.use(remarkRehype, {
				clobberPrefix: '',
				...footnoteLabels(options.words),
				handlers: { footnoteReference }
			})
			// Before the math: a heading's id comes from its formula's source, as its links do.
			.use(rehypeHeadingIds)
			.use(rehypeMath)
			.use(rehypeSanitize, noteSchema)
			.use(rehypeFragmentLinks)
			.use(rehypeExternalLinks, options)
			.use(rehypePrism)
			.use(rehypeTaskLabels)
			.use(rehypeTableScroll)
			.use(rehypeStringify);
		return processor.stringify(processor.runSync(tree, content));
	} finally {
		dropPrepared();
	}
}

/** The page's words and title, which the targets pass prepares a note with, as its render will. */
export interface TargetOptions {
	title?: string;
	words?: RendererWords;
	/**
	 * Reads the title from the note's own parse, so that one parse gives the title and the
	 * render. The leading heading that holds it is then left out, and `title` is not used.
	 */
	readTitle?: TitleReader;
}

/** Reads the title a note's parse gives. */
export type TitleReader = (parsed: Root) => string;

/**
 * The link and embed targets a note's text names, as the renderer will ask for them (markdown
 * links once per place they may point to). The tree it prepares is kept for a render on the
 * same thread (`prepared`). No page calls it: the server stores targets apart from the note's
 * place (`noteTargetParts`). It stays for the browser renderer's corpus (`corpus.ts`), the
 * linearity script and the renderer's tests.
 */
export function noteLinkTargets(
	content: string,
	path?: string,
	page: TargetOptions = {}
): { links: string[]; embeds: string[] } {
	return linkTargets(keepPrepared(content, path, page).tree, path);
}

/**
 * The link and embed targets a note's text names, apart from its place (`TargetParts`), as a
 * write stores them: `targetsAt` gives the page's targets from them for any path of the note.
 * With the note's `title`, the targets of the leading heading that holds it are kept apart
 * (`TargetParts.lead`): the page leaves that heading out, and an embedded note shows it. The
 * tree is not kept.
 */
export function noteTargetParts(content: string, title?: string): TargetParts {
	const tree = prepareTree(content, { words: NO_WORDS, resolveLink: () => null });
	const first = tree.children[0];
	if (
		title === undefined ||
		first?.type !== 'heading' ||
		first.depth !== 1 ||
		toString(first).trim() !== title
	) {
		return linkTargetParts(tree);
	}
	const { wikilinks, embeds, paths } = linkTargetParts({ type: 'root', children: [first] });
	tree.children.shift();
	const parts = linkTargetParts(tree);
	return wikilinks.length + embeds.length + paths.length
		? { ...parts, lead: { heading: title, wikilinks, embeds, paths } }
		: parts;
}

/** A note's tree, prepared as its render will prepare it and kept for that render. */
function keepPrepared(
	content: string,
	path: string | undefined,
	page: TargetOptions
): { tree: Root; title?: string } {
	const options: RenderOptions = {
		path,
		title: page.title,
		// The words do not change which targets a note names.
		words: page.words ?? NO_WORDS,
		resolveLink: () => null
	};
	makeRoom(content.length);
	const tree = prepareTree(content, options, page.readTitle);
	const key = preparedKey(content, options);
	if (key !== null) {
		const old = prepared.get(key);
		if (old) preparedChars -= old.chars;
		prepared.set(key, { tree, chars: content.length });
		preparedChars += content.length;
	}
	return { tree, title: page.readTitle ? options.title : undefined };
}

/** What a note's render may need beyond the core: Prism's languages, and KaTeX. */
export interface RenderNeeds {
	/** The languages its code blocks name. */
	languages: string[];
	/** Whether it has math. */
	math: boolean;
	/** The title `TargetOptions.readTitle` read, when it was given. */
	title?: string;
}

/** A fence line inside a Markdown code block, as Prism's Markdown reads it. */
const INNER_FENCE = /^```(.+)/gm;

/** The language Prism's Markdown makes of what follows an inner fence's backticks. */
function innerFenceLanguage(info: string): string | undefined {
	const named = info.replace(/\b#/g, 'sharp').replace(/\b\+\+/g, 'pp');
	return /[a-z][\w-]*/i.exec(named)?.[0].toLowerCase();
}

/**
 * Prepares a note as `noteLinkTargets` does, keeping its tree for the render, and tells what
 * the render may need: the browser loads those parts before it renders (decision 0149). A
 * Markdown block also needs the languages of its fences, which Prism's Markdown colours.
 */
export function noteRenderNeeds(
	content: string,
	path?: string,
	page: TargetOptions = {}
): RenderNeeds {
	const languages = new Set<string>();
	let math = false;
	const { tree, title } = keepPrepared(content, path, page);
	visit(tree, (node: Nodes) => {
		if (node.type === 'code' && node.lang) {
			languages.add(node.lang);
			if (node.lang === 'markdown' || node.lang === 'md') {
				for (const [, info] of node.value.matchAll(INNER_FENCE)) {
					const inner = innerFenceLanguage(info);
					if (inner) languages.add(inner);
				}
			}
		} else if (node.type === 'math' || node.type === 'inlineMath') math = true;
	});
	return { languages: [...languages], math, ...(title !== undefined && { title }) };
}
