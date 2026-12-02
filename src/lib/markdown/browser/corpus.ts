/**
 * Notes that the tests render on the server and in the browser's render worker, to prove the
 * two give the same HTML (decision 0149). They cover Obsidian's syntax (decision 0131), the HTML
 * allowlist (decision 0132), math and its limit (decision 0143), code in many languages, embeds,
 * footnotes, callouts and plain text. Each note's context is built as the server builds it:
 * the targets the renderer asks for, each with an answer for this reader.
 */
import { mixedNote } from '../mixed-note.ts';
import { noteLinkTargets, MAX_FORMULAS, type RendererWords } from '../render-core.ts';
import type { LinkTarget, NoteContext, ReadNote, RenderWords } from '../render-data.ts';
import type { BrowserRenderInput } from './render-job.ts';

const EN: RendererWords = {
	imageHidden: 'External image not shown',
	imageOpen: 'Open image from {host}',
	newTab: '(opens in a new tab)',
	queryHidden: 'The results of this query are not shown here.',
	footnotes: 'Footnotes',
	footnoteBack: 'Back to reference {n}'
};

const PT: RendererWords = {
	imageHidden: 'Imagem externa não mostrada',
	imageOpen: 'Abrir a imagem de {host}',
	newTab: '(abre num separador novo)',
	queryHidden: 'Os resultados desta pesquisa não aparecem aqui.',
	footnotes: 'Notas de rodapé',
	footnoteBack: 'Voltar à referência {n}'
};

const MISSING = 'No note you can open matches this link.';

/** Where a target goes for this reader: none for the notes the reader cannot open. */
function answer(target: string): LinkTarget | null {
	if (/missing|hidden|nowhere/i.test(target)) return null;
	const clean = target.replace(/^(\.\.?\/)+/, '').replace(/^\//, '');
	const path = clean.endsWith('.md') ? clean : `${clean}.md`;
	return { path, href: `/notes/${encodeURI(path)}` };
}

/**
 * The context of a note shown at `path`: each note's targets answered, and the notes it embeds.
 * `others` holds the notes the page read (null: gone since); a resolved note left out of it
 * stays a link, as past the server's limits.
 */
function contextOf(
	path: string | undefined,
	content: string,
	others: Record<string, string | null> = {}
): NoteContext {
	const notes = new Map<string, ReadNote | null>();
	const read = (notePath: string, text: string) => {
		const { links, embeds } = noteLinkTargets(text, notePath);
		notes.set(notePath, {
			content: text,
			links: new Map([...links, ...embeds].map((target) => [target, answer(target)]))
		});
	};
	if (path) read(path, content);
	for (const [notePath, text] of Object.entries(others)) {
		if (text === null) notes.set(notePath, null);
		else read(notePath, text);
	}
	return { path, notes };
}

function words(title?: string, rendererWords = EN): RenderWords {
	return { title, missingLabel: MISSING, words: rendererWords };
}

export interface CorpusNote extends BrowserRenderInput {
	name: string;
}

function note(
	name: string,
	content: string,
	options: {
		path?: string | null;
		title?: string;
		others?: Record<string, string | null>;
		pt?: boolean;
	} = {}
): CorpusNote {
	const path = options.path === null ? undefined : (options.path ?? 'Projects/Host.md');
	return {
		name,
		content,
		context: contextOf(path, content, options.others),
		words: words(options.title, options.pt ? PT : EN)
	};
}

const fence = (language: string, code: string) => {
	const marks = code.includes('```') ? '````' : '```';
	return `${marks}${language}\n${code}\n${marks}`;
};

/** The names of members that every object inherits, as the language of a fence inside Markdown. */
export const PROPERTY_NAMES = ['constructor', '__proto__', 'toString', 'hasOwnProperty'];

const PROPERTY_NAMED_FENCES = PROPERTY_NAMES.map((name) =>
	fence('markdown', fence(name, 'x'))
).join('\n\n');

const CODE = [
	fence('python', 'def f(x: int) -> int:\n    """Doc."""\n    return x ** 2  # square'),
	fence('py', 'print(f"{1 + 1}")'),
	fence(
		'js',
		'const css = css`a { color: red; }`;\nconst el = html`<b>${x}</b>`;\n/** @param {string} a */\nfunction g(a) { return a?.b ?? 1; }'
	),
	fence('javascript', 'class A extends B { #p = 1; static m() { return /re+/g; } }'),
	fence(
		'ts',
		'type T<K extends string> = Record<K, number>;\nexport async function h(): Promise<void> {}'
	),
	fence('tsx', 'const C = () => <div className="x">{n}</div>;'),
	fence('css', 'a:hover::before { content: "x"; color: #fff; margin: 0 auto !important; }'),
	fence(
		'html',
		'<!doctype html>\n<p class="a">&amp; &copy; text</p>\n<script>let a = 1 < 2;</script>\n<style>p { color: red; }</style>'
	),
	fence('xml', '<?xml version="1.0"?>\n<a b="c">&lt;</a>'),
	fence('json', '{ "a": [1, 2.5, true, null], "b": "c" }'),
	fence('bash', 'for f in *.md; do echo "$f" | wc -l; done # count'),
	fence('sh', 'export A=1 && ls -la ~/'),
	fence('sql', "SELECT a, count(*) FROM t WHERE b = 'x' GROUP BY a;"),
	fence('rust', 'fn main() { let v: Vec<u8> = vec![1]; println!("{v:?}"); }'),
	fence('go', 'package main\nfunc main() { fmt.Println("hi") }'),
	fence('c', '#include <stdio.h>\nint main(void) { return 0; }'),
	fence('cpp', 'template <typename T> T max(T a, T b) { return a > b ? a : b; }'),
	fence(
		'java',
		'/** Doc {@link Foo}. */\npublic class A { @Override public String toString() { return ""; } }'
	),
	fence('php', '<?php\n/** @var int */\n$a = [1, 2];\necho "x{$a[0]}";\n?>\n<p>html</p>'),
	fence('yaml', 'a: 1\nb: [x, y]\nc: |\n  text'),
	fence('diff', '- old\n+ new\n  same'),
	fence(
		'markdown',
		'# Title\n\n```python\nprint(1)\n```\n\n```js\nlet a = 1;\n```\n\n*em* and **strong**'
	),
	fence('md', '```css\na { b: c }\n```'),
	fence('mermaid', 'graph TD\n  A --> B'),
	fence('JS', 'upper case names no language'),
	fence('no-such-language', 'plain'),
	fence('', 'no language'),
	fence('shell-session', '$ echo hi\nhi'),
	fence('docker', 'FROM node:22\nRUN echo hi'),
	fence('ruby', 'def a = puts "#{1}"'),
	fence('erb', '<% if a %><%= b %><% end %>'),
	fence('latex', '\\section{A} $x$'),
	fence('regex', '^(?<a>\\d+)\\s*$')
].join('\n\n');

const HTML = `<details open class="x"><summary>More</summary>

Inside **details**.

</details>

Keys <kbd>Ctrl</kbd>+<kbd>C</kbd>, H<sub>2</sub>O, x<sup>2</sup>, a<br>b, <u>u</u> <mark>m</mark> <s>s</s> <del>d</del> <ins>i</ins> <small>sm</small> <abbr title="Hypertext">HTML</abbr> <span style="color:red">red</span>.

<div>shown as text</div> <iframe srcdoc="x"></iframe> <script>alert(1)</script> <img src=x onerror="alert(1)"> <svg onload="alert(1)"></svg>

[bad](javascript:alert(1)) <a href="javascript:alert(1)">a</a> <u><s>x</u></s> <!-- hidden --> <!-- open

Entities: &amp; &copy; &notin; &ThisIsNotOne; &#x1F600; &#169; &nbsp;|`;

const OBSIDIAN = `---
title: Front matter
tags: [a, b]
---
# Intro

A line
and the next line, ==highlight== and ==🔴 colour==, \\==not==, %%hidden%% shown.

%%
A block comment.
%%

- [ ] open
- [x] done
- [-] cancelled
- [/] half
  - nested ^item

Tags #project/alpha and #idea, not in \`#code\`. Text with an id. ^para

> A plain quote.

| a | b |
|---|---|
| [[Roadmap]] | [[Roadmap#Goals\\|alias]] |

Links: [[#Intro]], [[Roadmap#Goals]], [[Roadmap#^blk]], [[Missing note]], [md](Other%20note.md), [up](../Top.md#Head), [here](#Intro), [web](https://example.com).

Images: ![alt](https://example.com/a.png) ![local](a.png) ![ref][img]

[img]: https://example.com/b.png

\`\`\`query
tag:#idea
\`\`\`

\`\`\`base
views: []
\`\`\``;

const CALLOUTS = [
	'note',
	'abstract',
	'summary',
	'tldr',
	'info',
	'todo',
	'tip',
	'hint',
	'important',
	'success',
	'check',
	'done',
	'question',
	'help',
	'faq',
	'warning',
	'caution',
	'attention',
	'failure',
	'fail',
	'missing',
	'danger',
	'error',
	'bug',
	'example',
	'quote',
	'cite',
	'UNKNOWN'
]
	.map(
		(type, i) =>
			`> [!${type}]${i % 3 === 0 ? '-' : i % 3 === 1 ? '+' : ''} ${i % 2 ? `**Title** ${type}` : ''}\n> Body of ${type}.`
	)
	.join('\n\n')
	.concat(
		'\n\n> [!note] Outer\n> > [!tip] Inner\n> > With ![[Embedded]] and [[Roadmap]].\n\n> [!info]'
	);

const FOOTNOTES = `Text with a note[^1], again[^1], a named one[^name] and inline ones^[inline *note*] ^[nested ^[deeper]].

[^1]: The first.
[^name]: The named one, with [[Roadmap]].`;

const MATH = `# Energy $E=mc^2$

Inline $x^2 + y_1$, a display $$\\int_0^1 f(x)\\,dx$$ inside a line, prices $5 to $10, and a bad one $\\frac{1}{$.

$$
\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}
$$

\`\`\`math
x = 1
\`\`\`

[[#Energy $E=mc^2$]] and [[Roadmap|$x$ in a link]].`;

const EMBEDDED = `# Embedded

Its own text with $a^2$ and a [[Roadmap]] link.

## Section

Section text.[^1] Block here. ^blk

\`\`\`python
x = 1
\`\`\`

![[Deeper]]

[^1]: Embedded footnote.`;

const DEEPER = `Deeper text, ==marked==, and a loop: ![[Projects/Host]]

\`\`\`rust
let a = 1;
\`\`\``;

const HOST_WITH_EMBEDS = `# Host

![[Embedded]]

Before ![[Embedded#Section]] after.

![[Embedded#^blk]]

![[Hidden note]] ![[Gone]] ![[Unread]] ![[Projects/Host]]

## Intro

[[#Intro]] in the host.`;

/** The corpus, each note with its context and words. */
export function corpus(): CorpusNote[] {
	const embeds = { 'Embedded.md': EMBEDDED, 'Deeper.md': DEEPER, 'Gone.md': null };
	return [
		note('empty', ''),
		note('plain text', 'Just a line of text.\nA second line, & < > " \' characters.'),
		note('plain, no context', 'No note around this one: [[Roadmap]] ![[Embedded]].', {
			path: null
		}),
		note('title left out', '# My title\n\nBody.', { title: 'My title' }),
		note('obsidian syntax', OBSIDIAN),
		note('obsidian syntax in Portuguese', OBSIDIAN + '\n\n' + FOOTNOTES, { pt: true }),
		note('callouts', CALLOUTS, { others: embeds }),
		note('footnotes', FOOTNOTES),
		note('html allowlist', HTML),
		note('math', MATH),
		note(
			'math past the limit',
			Array.from({ length: MAX_FORMULAS + 5 }, (_, i) => `$x_{${i}}$`).join(' ')
		),
		note('code', CODE),
		// Prism's Markdown colours the code inside it with a language no block of the note names.
		note('a language named only inside markdown', fence('markdown', '```rust\nlet a = 1;\n```')),
		note('inner fences named like built-in properties', PROPERTY_NAMED_FENCES),
		note('embeds', HOST_WITH_EMBEDS, { others: embeds }),
		note('embedded math and code only', '![[Embedded]]', { others: embeds }),
		note('mixed note', mixedNote(40_000))
	];
}
