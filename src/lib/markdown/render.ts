import { unified, type Plugin } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkRehype from 'remark-rehype';
import rehypeSanitize, { defaultSchema, type Options as SanitizeSchema } from 'rehype-sanitize';
import rehypeStringify from 'rehype-stringify';
import { SKIP, visit } from 'unist-util-visit';
import { toString } from 'mdast-util-to-string';
import type { PhrasingContent, Root } from 'mdast';
import type { Element, Root as HastRoot } from 'hast';
import { m } from '#lib/paraglide/messages.js';
import { WIKILINK } from './extract.ts';

export interface RenderOptions {
	/** Returns the href of the note a wikilink target points to, or null when there is none. */
	resolveLink: (target: string) => string | null;
	/** Tooltip on links to notes that do not exist. */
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
			{ type: 'text', value: options.imageLinkLabel?.(host) ?? m.notes_image_open({ host }) },
			{
				type: 'emphasis',
				children: [{ type: 'text', value: ` ${options.newTabLabel ?? m.notes_new_tab()}` }],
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

/** Drops the front matter block and turns `[[target#heading|alias]]` into links. */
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
		const label = options.imageLabel ?? m.notes_image_hidden();
		const definitions = new Map<string, string>();
		visit(tree, 'definition', (node) => {
			definitions.set(node.identifier.toLowerCase(), node.url);
		});
		visit(tree, (node, index, parent) => {
			if ((node.type !== 'image' && node.type !== 'imageReference') || !parent) return;
			if (index === undefined) return;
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
			const replacement = link
				? [placeholder, { type: 'text' as const, value: ' ' }, link]
				: [placeholder];
			parent.children.splice(index, 1, ...replacement);
			return [SKIP, index + replacement.length];
		});
	}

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
		parent.children.splice(index, 1, ...parts);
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

/** Renders note markdown to sanitised HTML. Mermaid blocks stay as `code.language-mermaid`. */
export function renderNote(content: string, options: RenderOptions): string {
	const file = unified()
		.use(remarkParse)
		.use(remarkGfm)
		.use(remarkFrontmatter, ['yaml'])
		.use(remarkNoteSyntax, options)
		.use(remarkRehype)
		.use(rehypeSanitize, schema)
		.use(rehypeTaskLabels)
		.use(rehypeTableScroll)
		.use(rehypeStringify)
		.processSync(content);
	return String(file);
}

/** Builds a resolver: exact path (without `.md`) first, then the note name. */
export function linkResolver(
	paths: string[],
	hrefFor: (path: string) => string
): RenderOptions['resolveLink'] {
	const byPath = new Map<string, string>();
	const byName = new Map<string, string>();
	for (const path of paths) {
		const noExt = path.replace(/\.md$/i, '').toLowerCase();
		byPath.set(noExt, path);
		const name = noExt.split('/').pop() ?? noExt;
		if (!byName.has(name)) byName.set(name, path);
	}
	return (target) => {
		const key = target.replace(/\.md$/i, '').toLowerCase();
		const path = byPath.get(key) ?? (key.includes('/') ? undefined : byName.get(key));
		return path ? hrefFor(path) : null;
	};
}
