import { describe, expect, it, vi } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import type { PhrasingContent, Root } from 'mdast';
import { analyzeNote } from './extract';
import { targetsAt, withoutComments } from './obsidian';
import {
	footnoteReference,
	MAX_EMBED_CHARS,
	MAX_FORMULAS,
	noteLinkTargets,
	noteRenderNeeds,
	noteTargetParts,
	renderNote,
	type EmbeddedNote
} from './render';
import { rendererWords } from './words';
import { rowText, SAMPLE_ROWS, type Row } from './linear-inline-cases';

vi.mock('yaml', async (importOriginal) => {
	const actual = await importOriginal<typeof import('yaml')>();
	return { ...actual, parse: vi.fn(actual.parse) };
});

const words = rendererWords();
const options = { resolveLink: () => null, imageLabel: 'External image not shown', words };

/** A note's link to another site, as the reader shows it (decision 0169). */
const siteLink = (href: string, html: string) =>
	`<a href="${href}" target="_blank" rel="noopener">${html}<span class="sr-only"> ${words.newTab}</span></a>`;

describe('images in notes', () => {
	it('become a placeholder with their alt text, never an image that loads', () => {
		const html = renderNote(
			'![Floor plan](https://tracker.example/pixel.png?reader=1) and ![](//cdn.example/a.png)\n\n![ref][x]\n\n[x]: https://tracker.example/b.png',
			options
		);
		expect(html).not.toContain('<img');
		expect(html).not.toContain('src=');
		expect(html).toContain(
			'<span class="image-placeholder" title="External image not shown">External image not shown: Floor plan</span>'
		);
		expect(html).toContain('>External image not shown</span>');
		expect(html).toContain('External image not shown: ref');
	});

	it('get a discreet link that opens an http(s) image in a new tab, without a referrer', () => {
		const html = renderNote(
			'![Floor plan](https://tracker.example/pixel.png?reader=1)\n\n![ref][x]\n\n[x]: http://cdn.example/b.png',
			{ ...options, imageLinkLabel: (host) => `Open image from ${host}`, newTabLabel: '(new tab)' }
		);
		expect(html).toContain(
			'<a href="https://tracker.example/pixel.png?reader=1" class="image-link" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Open image from tracker.example<span class="sr-only"> (new tab)</span></a>'
		);
		expect(html).toContain('href="http://cdn.example/b.png"');
		expect(html).toContain('Open image from cdn.example');
	});

	it('get no link for an address that is not absolute http(s)', () => {
		for (const src of [
			'//cdn.example/a.png',
			'javascript:alert(1)',
			'data:image/png;base64,AAAA',
			'file:///etc/passwd',
			'img/local.png',
			''
		]) {
			const html = renderNote(`![x](${src})`, options);
			expect(html, src).not.toContain('<a');
			expect(html, src).toContain('image-placeholder');
		}
	});

	it('stay as images where asked (emails the company writes)', () => {
		const html = renderNote('![Logo](https://example.com/logo.png)', {
			resolveLink: () => null,
			images: 'keep',
			words
		});
		expect(html).toContain('<img src="https://example.com/logo.png" alt="Logo">');
	});
});

describe('links in notes (decision 0169)', () => {
	const NEW_TAB =
		' target="_blank" rel="noopener">site<span class="sr-only"> (opens in a new tab)</span></a>';
	const en = { ...options, words: rendererWords('en'), origin: 'https://notes.example' };

	it('open a new tab when they lead to another site, and say so', () => {
		for (const [markdown, href] of [
			['[site](https://example.com)', 'https://example.com'],
			['[site](http://notes.example)', 'http://notes.example'],
			['[site](//example.com/a)', '//example.com/a'],
			['[site][x]\n\n[x]: https://example.com/b', 'https://example.com/b']
		]) {
			expect(renderNote(markdown, en), markdown).toBe(`<p><a href="${href}"${NEW_TAB}</p>`);
		}
		expect(renderNote('See https://example.com/c.', en)).toContain(
			'<a href="https://example.com/c" target="_blank" rel="noopener">'
		);
		expect(renderNote('[site](https://example.com)', { ...en, origin: undefined })).toContain(
			NEW_TAB
		);
	});

	it('say it in the language of the reader', () => {
		const pt = { ...en, words: rendererWords('pt-pt') };
		expect(renderNote('[site](https://example.com)', pt)).toContain(
			`<span class="sr-only"> ${pt.words.newTab}</span>`
		);
	});

	it('stay in the tab when they lead to a note, a part of the page or this site', () => {
		const html = renderNote(
			'[[Plan]] [plan](Plan.md) [part](#part) [own](https://notes.example/notes/Plan) [mail](mailto:a@example.com)\n\n## Part\n\nText[^1].\n\n[^1]: A footnote.',
			{ ...en, path: 'Here.md', resolveLink: () => '/notes/Plan' }
		);
		expect(html.match(/<a /g)).toHaveLength(7);
		expect(html).not.toContain('target=');
		expect(html).not.toContain('new tab');
	});

	it('open a new tab from an embedded note too, once per link', () => {
		const html = renderNote('![[Box]]\n\n![Plan](https://example.com/a.png)', {
			...en,
			embed: () => ({
				path: 'Box.md',
				href: '/notes/Box',
				content: '[site](https://example.com)',
				resolveLink: () => null
			})
		});
		expect(html).toContain(`<a href="https://example.com"${NEW_TAB}`);
		// The link to the blocked image has its own words and attributes.
		expect(html.match(/opens in a new tab/g)).toHaveLength(2);
	});

	it('say it inside the link when it holds a blocked image, which has a link of its own', () => {
		const html = renderNote('[![Plan](https://example.com/a.png)](https://example.com)', en);
		const own = html.indexOf('(opens in a new tab)');
		expect(own).toBeGreaterThan(html.indexOf('<a href="https://example.com" target="_blank"'));
		expect(own).toBeLessThan(html.indexOf('class="image-link"'));
		expect(html.match(/opens in a new tab/g)).toHaveLength(2);
	});

	it('keep the address and the words of the heading they are in', () => {
		expect(renderNote('## See [site](https://example.com)', en)).toContain(
			'id="user-content-h-see-site"'
		);
	});

	it('stay as written in a document (legal pages, emails)', () => {
		const html = renderNote('[site](https://example.com)', { ...en, flavour: 'document' });
		expect(html).toBe('<p><a href="https://example.com">site</a></p>');
	});
});

describe('task lists', () => {
	it('label each checkbox with its item, up to a nested list', () => {
		const html = renderNote('- [x] Pay the **water**\n  - detail\n- [ ] Call', options);
		expect(html).toContain(
			'<li class="task-list-item"><label><input type="checkbox" checked disabled> Pay the <strong>water</strong>\n</label><ul>'
		);
		expect(html).toContain(
			'<li class="task-list-item"><label><input type="checkbox" disabled> Call</label></li>'
		);
	});

	it('label the checkbox of a loose list inside its paragraph', () => {
		const html = renderNote('- [ ] One\n\n- [x] Two', options);
		expect(html).toContain('<p><label><input type="checkbox" disabled> One</label></p>');
	});

	it('leave lists without tasks as they are', () => {
		expect(renderNote('- One\n- Two', options)).toBe('<ul>\n<li>One</li>\n<li>Two</li>\n</ul>');
	});
});

describe('tables', () => {
	it('sit in their own scroll box, each one', () => {
		const html = renderNote(
			'| A | B |\n| --- | --- |\n| 1 | 2 |\n\nText.\n\n| C |\n| --- |\n| 3 |',
			options
		);
		expect(html.match(/<div class="table-scroll"><table>/g)).toHaveLength(2);
		expect(html.match(/<\/table><\/div>/g)).toHaveLength(2);
		expect(html).toContain('<p>Text.</p>');
	});

	it('cannot get the scroll box class from markdown', () => {
		const html = renderNote('<div class="table-scroll">x</div>', options);
		expect(html).not.toMatch(/<div[^>]*table-scroll/);
	});
});

/** Every `href="#…"` of the HTML names an `id` in it. */
function expectFragmentsResolve(html: string) {
	const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
	const hrefs = [...html.matchAll(/ href="#([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
	expect(hrefs.length).toBeGreaterThan(0);
	for (const href of hrefs) expect(ids, href).toContain(href);
}

describe('footnotes (#62)', () => {
	it('link to their note and back, each href to an id of the page', () => {
		const html = renderNote(
			'Text[^1] and more[^note].\n\n[^1]: The note.\n\n[^note]: Another.',
			options
		);
		expect(html).toContain('href="#user-content-fn-1"');
		expect(html).toContain('id="user-content-fn-1"');
		expect(html).toContain('href="#user-content-fnref-1"');
		expect(html).toContain('id="user-content-fnref-1"');
		expect(html).not.toContain('user-content-user-content-');
		expectFragmentsResolve(html);
	});

	it('link the same way in a document (legal and docs pages, emails)', () => {
		const html = renderNote('Text[^1] and again[^1].\n\n[^1]: The note.', {
			resolveLink: () => null,
			flavour: 'document',
			words
		});
		expect(html).toContain('id="user-content-fn-1"');
		expect(html).not.toContain('user-content-user-content-');
		expectFragmentsResolve(html);
	});

	it('say their words in the language asked for, in notes and documents', () => {
		const md = 'Text[^1] and again[^1].\n\n[^1]: The note.';
		for (const flavour of ['note', 'document'] as const) {
			const pt = renderNote(md, { ...options, flavour, words: rendererWords('pt-pt') });
			expect(pt, flavour).toContain('id="user-content-footnote-label">Notas de rodapé</h2>');
			expect(pt, flavour).toContain('aria-label="Voltar à referência 1"');
			expect(pt, flavour).toContain('aria-label="Voltar à referência 1-2"');
			const en = renderNote(md, { ...options, flavour, words: rendererWords('en') });
			expect(en, flavour).toContain('id="user-content-footnote-label">Footnotes</h2>');
			expect(en, flavour).toContain('aria-label="Back to reference 1"');
			expect(en, flavour).toContain('aria-label="Back to reference 1-2"');
		}
	});

	it('include inline footnotes, numbered where they stand', () => {
		const html = renderNote('First^[inline *note*] then[^1].\n\n[^1]: Defined.', options);
		expect(html).toMatch(/fn-inline-note-1"[^>]*>1<\/a>/);
		expect(html).toMatch(/fn-1"[^>]*>2<\/a>/);
		expect(html).toContain('inline <em>note</em>');
		expectFragmentsResolve(html);
	});

	it('leave `^[]` as text', () => {
		const html = renderNote('a ^[] b ^[x] c', options);
		expect(html.match(/data-footnote-ref/g)).toHaveLength(1);
		expect(html).toContain('a ^[] b');
	});

	it('keep a line ending in an inline footnote as a line break, as in a paragraph', () => {
		const html = renderNote('One^[first\nsecond\nthird] two', options);
		expect(html.match(/data-footnote-ref/g)).toHaveLength(1);
		expect(html).toMatch(/first<br>\s*second<br>\s*third/);
		expect(html).not.toContain('firstsecond');
	});
});

describe('raw HTML in notes (#63)', () => {
	it('renders a block of allowed tags, its text included', () => {
		const html = renderNote(
			'<details>\n<summary>Open</summary>\nHidden text\n</details>\n\n<details open>\n<summary>Shown</summary>\n\nWith **markdown**.\n\n</details>',
			options
		);
		expect(html).toContain('<details><summary>Open</summary><p>Hidden text</p></details>');
		expect(html).toContain('<details open><summary>Shown</summary>');
		expect(html).toContain('<p>With <strong>markdown</strong>.</p>');
	});

	it('drops the tags of a <summary> outside a rendered <details> and keeps its words', () => {
		const open = renderNote('<details>\n<summary>Title</summary>\n\nBody', options);
		expect(open).not.toContain('<summary');
		expect(open).not.toContain('summary>');
		expect(open).toContain('&#x3C;details>');
		expect(open).toContain('Title');
		expect(open).toContain('<p>Body</p>');
		expect(renderNote('<summary>Alone</summary>', options)).toBe('<p>Alone</p>');
		expect(renderNote('A <summary>word</summary> here', options)).toBe('<p>A word here</p>');
		expect(renderNote('<u><summary>Deep</summary></u>', options)).toBe('<p><u>Deep</u></p>');
	});

	it('renders allowed inline tags and drops their attributes', () => {
		const html = renderNote(
			'A <u>line</u> with <kbd>Ctrl</kbd>, <mark>m</mark>, <sub>1</sub><sup>2</sup>, <s>s</s> <del>d</del> <ins>i</ins> <small>sm</small> <span style="color:red" class="x">red</span> and <abbr title="HyperText">HTML</abbr>.',
			options
		);
		expect(html).toBe(
			'<p>A <u>line</u> with <kbd>Ctrl</kbd>, <mark>m</mark>, <sub>1</sub><sup>2</sup>, <s>s</s> <del>d</del> <ins>i</ins> <small>sm</small> <span>red</span> and <abbr title="HyperText">HTML</abbr>.</p>'
		);
	});

	it('turns <br> into a line break', () => {
		expect(renderNote('Line one<br>line two<br/>three', options)).toBe(
			'<p>Line one<br>\nline two<br>\nthree</p>'
		);
	});

	it('shows every other tag as text, so no words disappear', () => {
		const html = renderNote(
			'<div>div text</div>\n\n<iframe src="https://example.com"></iframe>\n\nA <placeholder> word.',
			options
		);
		expect(html).toContain('<p>&#x3C;div>div text&#x3C;/div></p>');
		expect(html).toContain('<p>&#x3C;iframe src="https://example.com">&#x3C;/iframe></p>');
		expect(html).toContain('A &#x3C;placeholder> word.');
		expect(html).not.toMatch(/<(div|iframe|placeholder)[\s>]/);
	});

	it('runs nothing: scripts, handlers, styles, frames and javascript: links stay inert', () => {
		const html = renderNote(
			[
				'<script>alert(1)</script>',
				'<details open ontoggle="alert(1)"><summary onclick="alert(2)">S</summary>x</details>',
				'<u onmouseover="alert(3)" style="color:red">u</u> <img src=x onerror="alert(4)">',
				'<a href="javascript:alert(5)">a</a> [md](javascript:alert(6)) <svg onload="alert(7)">',
				'<style>p{}</style>',
				'<iframe srcdoc="<script>alert(8)</script>"></iframe>'
			].join('\n\n'),
			options
		);
		expect(html).not.toMatch(/<(script|img|svg|style|iframe)[\s>]/);
		expect(html).not.toMatch(/<[^>]+\son\w+=/);
		expect(html).not.toMatch(/<[^>]+\sstyle=/);
		expect(html).not.toMatch(/<a [^>]*href="javascript:/);
		expect(html).toContain('&#x3C;script>alert(1)&#x3C;/script>');
		expect(html).toContain('<details open><summary>S</summary>');
		expect(html).toContain('<u>u</u>');
		expect(html).toContain('<a>md</a>');
	});

	it('shows unclosed, misnested and split tags as text', () => {
		const html = renderNote(
			'<u>never closed\n\n<u><s>misnested</u></s>\n\n<scr\nipt>alert(1)</script>\n\n<u\nonclick="x">split</u>',
			options
		);
		expect(html).toContain('<p>&#x3C;u>never closed</p>');
		expect(html).toContain('<p>&#x3C;u><s>misnested&#x3C;/u></s></p>');
		expect(html).toContain('&#x3C;scr<br>\nipt>alert(1)&#x3C;/script>');
		expect(html).toContain('<u>split</u>');
		expect(html).not.toContain('onclick');
	});

	it('hides HTML comments', () => {
		expect(renderNote('Before <!-- hidden --> after', options)).toBe('<p>Before  after</p>');
	});
});

describe("Obsidian's syntax in notes (#61)", () => {
	const links = {
		...options,
		resolveLink: (target: string) =>
			target.toLowerCase().includes('missing') ? null : `/notes/${encodeURI(target)}`
	};

	it('highlights ==text==, the colour emoji form too', () => {
		expect(renderNote('A ==highlight== and ==🔴 red **bold**==', options)).toBe(
			'<p>A <mark>highlight</mark> and <mark>🔴 red <strong>bold</strong></mark></p>'
		);
	});

	it('breaks a line at a single newline', () => {
		expect(renderNote('One\nTwo', options)).toBe('<p>One<br>\nTwo</p>');
	});

	it('highlights fenced code with Prism and leaves Mermaid as text', () => {
		const html = renderNote(
			'```js\nconst a = 1;\n```\n\n```mermaid\ngraph TD; A-->B\n```\n\n```nolang\nx\n```',
			options
		);
		expect(html).toContain('<code class="language-js"><span class="token keyword">const</span>');
		expect(html).toContain('<code class="language-mermaid">graph TD; A-->B\n</code>');
		expect(html).toContain('<code class="language-nolang">x\n</code>');
	});

	it.each(['constructor', '__proto__', 'toString', 'hasOwnProperty'])(
		'renders an inner fence named %s in Markdown as one with an unknown language',
		(name) => {
			const note = (language: string) =>
				renderNote(`\`\`\`\`markdown\n\`\`\`${language}\nx\n\`\`\`\n\`\`\`\`\n`, options);
			// Prism names the block's class after the first word of the name, in lower case.
			const word = /[a-z][\w-]*/i.exec(name)?.[0].toLowerCase() ?? '';
			const same = note(name).replaceAll(name, 'nolang').replaceAll(word, 'nolang');
			expect(same).toBe(note('nolang'));
			expect(same).toContain('token code-block language-nolang');
		}
	);

	it('tells that a Markdown block needs the languages of the fences inside it', () => {
		const { languages } = noteRenderNeeds(
			'````md\n```rust\nlet a = 1;\n```\n```C++\nint a;\n```\n```\nplain\n```\n````\n\n```python\nx\n```'
		);
		expect(languages.sort()).toEqual(['cpp', 'md', 'python', 'rust']);
	});

	it('shows a task with any mark as checked', () => {
		const html = renderNote('- [ ] open\n- [-] cancelled\n- [~] other\n- [x] done', options);
		expect(html.match(/checked disabled/g)).toHaveLength(3);
		expect(html).toContain('<label><input type="checkbox" checked disabled> cancelled</label>');
		expect(html).not.toContain('[-]');
	});

	it('renders math as MathML, and leaves prices as text', () => {
		const html = renderNote(
			'Area $x^2$ and $$\\frac{a}{b}$$ here. It costs $5 to $10.\n\n$$\n\\int_0^1 x\\,dx\n$$',
			options
		);
		expect(html).toContain('<span class="katex"><math xmlns="http://www.w3.org/1998/Math/MathML">');
		expect(html).toContain('<msup><mi>x</mi><mn>2</mn></msup>');
		expect(html).toContain(
			'<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><semantics><mrow><mfrac>'
		);
		expect(html).toContain('It costs $5 to $10.');
		expect(html).toContain('<msubsup><mo>∫</mo>');
		expect(html).not.toContain('style=');
	});

	it('shows a ```math block as code, as Obsidian does', () => {
		const html = renderNote('```math\nE=mc^2\n```\n\n$$\nE=mc^2\n$$', options);
		expect(html).toContain('<pre><code class="language-math">E=mc^2\n</code></pre>');
		expect(html.match(/<math /g)).toHaveLength(1);
		expect(html).toContain('display="block"');
	});

	it('draws the first MAX_FORMULAS formulas of a page and shows the rest as code', () => {
		const html = renderNote('$x$ '.repeat(MAX_FORMULAS + 3), options);
		expect(html.match(/<math /g)).toHaveLength(MAX_FORMULAS);
		expect(html.match(/<code class="language-math math-inline">x<\/code>/g)).toHaveLength(3);
		expect(html.lastIndexOf('<math ')).toBeLessThan(html.indexOf('<code'));
	});

	it('counts the formulas of embedded notes in the same page', () => {
		const embed = (target: string): EmbeddedNote | null =>
			target === 'Box'
				? { path: 'Box.md', href: '/notes/Box.md', content: '$y$ $y$', resolveLink: () => null }
				: null;
		const html = renderNote(`${'$x$ '.repeat(MAX_FORMULAS - 1)}\n\n![[Box]]`, {
			...options,
			embed
		});
		expect(html.match(/<math /g)).toHaveLength(MAX_FORMULAS);
		expect(html).toContain('<code class="language-math math-inline">y</code>');
	});

	it('hides comments, inline and across blocks, but not in code', () => {
		const html = renderNote(
			'Before %%hidden #tag%% after `%%code%%`\n\n%%\nblock\n\n- a list\n%%\n\nEnd',
			options
		);
		expect(html).toBe('<p>Before  after <code>%%code%%</code></p>\n<p>End</p>');
	});

	it('gives headings ids that heading links open', () => {
		const html = renderNote(
			'## My Heading\n\n[[Note#My Heading]] [[#My Heading]] [[Note#Part#Sub part|alias]] [same](#My%20Heading)',
			links
		);
		expect(html).toContain('<h2 id="user-content-h-my-heading">My Heading</h2>');
		expect(html).toContain(
			'<a href="/notes/Note#user-content-h-my-heading" class="wikilink">Note › My Heading</a>'
		);
		expect(html).toContain('<a href="#user-content-h-my-heading" class="wikilink">My Heading</a>');
		expect(html).toContain(
			'<a href="/notes/Note#user-content-h-sub-part" class="wikilink">alias</a>'
		);
		expect(html).toContain('<a href="#user-content-h-my-heading">same</a>');
		expectFragmentsResolve(html);
	});

	it('gives a heading with math the id its wikilink opens, and keeps the link text', () => {
		const html = renderNote(
			'## Energy $E=mc^2$\n\n[[#Energy $E=mc^2$]] and [[Note#Energy $E=mc^2$|energy]], then $x$',
			links
		);
		expect(html).toContain('<h2 id="user-content-h-energy-emc2">Energy <span class="katex">');
		expect(html).toContain(
			'<a href="#user-content-h-energy-emc2" class="wikilink">Energy $E=mc^2$</a>'
		);
		expect(html).toContain(
			'<a href="/notes/Note#user-content-h-energy-emc2" class="wikilink">energy</a>'
		);
		// Math outside a link stays math.
		expect(html.match(/<math /g)).toHaveLength(2);
		expectFragmentsResolve(html);
	});

	it('hides block identifiers and anchors links to their block', () => {
		const html = renderNote(
			'A paragraph ^para1\n\n- item ^item-1\n- other\n\n> quote\n\n^quote\n\n[[#^para1|above]] [[Note#^item-1]]',
			links
		);
		expect(html).toContain('<p id="user-content-^para1">A paragraph</p>');
		expect(html).toContain('<li id="user-content-^item-1">item</li>');
		expect(html).toContain('<blockquote id="user-content-^quote">');
		expect(html).toContain(
			'<a href="/notes/Note#user-content-%5Eitem-1" class="wikilink">Note</a>'
		);
		expect(html).not.toMatch(/\^(para1|item-1|quote)</);
		expectFragmentsResolve(html);
	});

	it('opens notes named by markdown links, from the note folder first', () => {
		const asked: string[] = [];
		const html = renderNote(
			'[up](../Other%20note.md) [top](Projects/Plan.md#Goals) [name](Plan.md) [missing](missing.md) [site](https://example.com) [mail](mailto:a@example.com)',
			{
				...options,
				path: 'Work/Notes/Here',
				resolveLink: (target) => {
					asked.push(target);
					const known = ['Work/Other note.md', 'Projects/Plan.md', 'Plan.md'];
					return known.includes(target) ? `/notes/${encodeURI(target.replace(/\.md$/, ''))}` : null;
				}
			}
		);
		expect(html).toContain('<a href="/notes/Work/Other%20note">up</a>');
		expect(html).toContain('<a href="/notes/Projects/Plan#user-content-h-goals">top</a>');
		expect(asked).toContain('Work/Notes/Projects/Plan.md');
		expect(html).toContain('<span class="wikilink-missing" title="">missing</span>');
		expect(html).toContain(siteLink('https://example.com', 'site'));
		expect(html).toContain('<a href="mailto:a@example.com">mail</a>');
	});

	it('shows inline tags as tag chips, never in code or link text', () => {
		const html = renderNote(
			'A #tag, a #nested/tag and (#paren) but not a#b, `#code` or [#link](https://x.example)',
			options
		);
		expect(html).toContain('<span class="note-tag">#tag</span>');
		expect(html).toContain('<span class="note-tag">#nested/tag</span>');
		expect(html).toContain('(<span class="note-tag">#paren</span>)');
		expect(html).toContain('not a#b');
		expect(html).toContain('<code>#code</code>');
		expect(html).toContain(siteLink('https://x.example', '#link'));
	});

	it('keeps the tag chip class away from the tokens Prism writes for HTML tags', () => {
		const html = renderNote('```html\n<div class="a">#x</div>\n```\n\nand #real', options);
		expect(html).toContain('<span class="token tag">');
		expect(html).not.toMatch(/class="tag"/);
		expect(html.match(/note-tag/g)).toHaveLength(1);
		expect(html).toContain('<span class="note-tag">#real</span>');
	});

	it('shows query and Bases blocks with a line that says their results are not shown', () => {
		const html = renderNote('```query\ntag:#x\n```\n\n```base\nfilters: x\n```', {
			...options,
			queryLabel: 'Not shown here.'
		});
		expect(html).toContain(
			'<div class="query-block"><p class="query-block-label">Not shown here.</p><pre><code class="language-query">tag:#x\n</code></pre></div>'
		);
		expect(html).toContain('<code class="language-base">filters: x\n</code>');
	});
});

describe('callouts', () => {
	it('render every type and alias, in any case, an unknown type as a note', () => {
		const types: Record<string, string> = {
			note: 'note',
			abstract: 'abstract',
			summary: 'abstract',
			TLDR: 'abstract',
			info: 'info',
			todo: 'todo',
			tip: 'tip',
			hint: 'tip',
			Important: 'tip',
			success: 'success',
			check: 'success',
			done: 'success',
			question: 'question',
			help: 'question',
			faq: 'question',
			warning: 'warning',
			caution: 'warning',
			attention: 'warning',
			failure: 'failure',
			fail: 'failure',
			missing: 'failure',
			danger: 'danger',
			error: 'danger',
			bug: 'bug',
			example: 'example',
			quote: 'quote',
			cite: 'quote',
			whatever: 'note'
		};
		for (const [type, kind] of Object.entries(types)) {
			const html = renderNote(`> [!${type}]\n> Body`, options);
			const title = type.charAt(0).toUpperCase() + type.slice(1).toLowerCase();
			expect(html, type).toBe(
				`<div class="callout callout-${kind}"><div class="callout-title">${title}</div><div class="callout-content"><p>Body</p></div></div>`
			);
		}
	});

	it('take a custom title with markdown, and may have no body', () => {
		expect(renderNote('> [!tip] My **own** title', options)).toBe(
			'<div class="callout callout-tip"><div class="callout-title">My <strong>own</strong> title</div></div>'
		);
	});

	it('fold with - (closed) and + (open), without scripts', () => {
		expect(renderNote('> [!faq]- Closed\n> Hidden', options)).toBe(
			'<details class="callout callout-question"><summary class="callout-title">Closed</summary><div class="callout-content"><p>Hidden</p></div></details>'
		);
		expect(renderNote('> [!faq]+ Open\n> Shown', options)).toContain(
			'<details class="callout callout-question" open><summary class="callout-title">Open</summary>'
		);
	});

	it('nest at any depth, with markdown and links in the body', () => {
		const html = renderNote(
			'> [!note] Outer\n> Text with [[Note]] and **bold**\n> > [!todo]\n> > > [!warning]- Deep\n> > > - item',
			{ ...options, resolveLink: () => '/notes/Note' }
		);
		expect(html).toContain(
			'<p>Text with <a href="/notes/Note" class="wikilink">Note</a> and <strong>bold</strong></p>'
		);
		expect(html).toContain(
			'<div class="callout callout-todo"><div class="callout-title">Todo</div>'
		);
		expect(html).toContain(
			'<details class="callout callout-warning"><summary class="callout-title">Deep</summary><div class="callout-content"><ul>'
		);
		expect(html).not.toContain('[!');
	});

	it('leave plain quotes as quotes', () => {
		expect(renderNote('> Just a quote', options)).toBe(
			'<blockquote>\n<p>Just a quote</p>\n</blockquote>'
		);
	});
});

describe('note embeds', () => {
	const notes: Record<string, string> = {
		Plan: '# Plan\n\nIntro.\n\n## Goals\n\nGrow ^goal1\n\n### Detail\n\nDeep.\n\n## Other\n\nNot shown.',
		Loop: 'Loop text ![[Loop]] end.',
		A: 'A embeds ![[B]]',
		B: 'B embeds ![[C]]',
		C: 'C embeds ![[D]]',
		D: 'D text',
		Notes: 'Has a footnote[^1].\n\n[^1]: Embedded note.',
		Box: '## Energy $E=mc^2$\n\nMass and light.\n\n## Other\n\nNot shown.',
		Spaced: '## A  B\n\nTwo spaces.\n\n## Other\n\nNot shown.',
		Lang: '## C++\n\nPlus plus.\n\n## C\n\nJust C.\n\n## Other\n\nNot shown.',
		Dash: '## A-B\n\nWith a dash.\n\n## A B\n\nWith a space.\n\n## Other\n\nNot shown.'
	};
	function embed(target: string): EmbeddedNote | null {
		if (!(target in notes)) return null;
		return {
			path: target,
			href: `/notes/${target}`,
			content: notes[target],
			resolveLink: (t) => (t in notes ? `/notes/${t}` : null),
			embed
		};
	}
	const withNotes = {
		...options,
		resolveLink: (t: string) => (t in notes ? `/notes/${t}` : null),
		embed
	};

	it('show the embedded note in a box with a link to it', () => {
		const html = renderNote('Before\n![[Plan]]\nAfter', withNotes);
		expect(html).toContain(
			'<p>Before</p>\n<div class="note-embed"><p class="note-embed-title"><a href="/notes/Plan" class="wikilink">Plan</a></p><h1'
		);
		expect(html).toContain('<p>Not shown.</p>');
		expect(html).toContain('</div>\n<p>After</p>');
		expect(html).not.toContain('![[');
	});

	it('show only the heading section or the block they name', () => {
		const section = renderNote('![[Plan#Goals]]', withNotes);
		expect(section).toContain('Plan › Goals');
		expect(section).toContain('Grow');
		expect(section).toContain('Deep.');
		expect(section).not.toContain('Intro.');
		expect(section).not.toContain('Not shown.');
		const block = renderNote('![[Plan#^goal1]]', withNotes);
		// The copy gets an id of its own, so the host's own `^goal1` stays the only one.
		expect(block).toContain('<p id="user-content-embed-1-^goal1">Grow</p>');
		expect(block).not.toContain('Deep.');
	});

	it('find the section of a heading with math, by the slug its links use', () => {
		const html = renderNote('![[Box#Energy $E=mc^2$]]', withNotes);
		expect(html).toContain('Box › Energy $E=mc^2$');
		expect(html).toContain('Mass and light.');
		expect(html).not.toContain('Not shown.');
		expect(html).not.toContain('![[');
	});

	it('match a heading by its words first, and by its slug only when none has them', () => {
		const spaced = renderNote('![[Spaced#A B]]', withNotes);
		expect(spaced).toContain('Two spaces.');
		expect(spaced).not.toContain('![[');
		const lang = renderNote('![[Lang#C]]', withNotes);
		expect(lang).toContain('Just C.');
		expect(lang).not.toContain('Plus plus.');
		const dash = renderNote('![[Dash#A B]]', withNotes);
		expect(dash).toContain('With a space.');
		expect(dash).not.toContain('With a dash.');
	});

	it('look like a missing link when the reader can open no such note', () => {
		expect(renderNote('![[Secret]]', { ...withNotes, missingLabel: 'No note' })).toBe(
			'<p><span class="wikilink-missing" title="No note">Secret</span></p>'
		);
		expect(renderNote('![[Plan]]', { ...options, missingLabel: 'No note' })).toBe(
			'<p><span class="wikilink-missing" title="No note">Plan</span></p>'
		);
	});

	it('stop at a loop and past three levels, with a link instead', () => {
		const loop = renderNote('![[Loop]]', withNotes);
		expect(loop.match(/class="note-embed"/g)).toHaveLength(1);
		expect(loop).toContain('Loop text <a href="/notes/Loop" class="wikilink">Loop</a> end.');
		const deep = renderNote('![[A]]', withNotes);
		expect(deep.match(/class="note-embed"/g)).toHaveLength(3);
		expect(deep).toContain('C embeds <a href="/notes/D" class="wikilink">D</a>');
	});

	it('keep the footnotes of the embedded note apart from the host', () => {
		const html = renderNote('Host[^1].\n\n![[Notes]]\n\n[^1]: Host note.', withNotes);
		expect(html).toContain('Host note.');
		expect(html).toContain('Embedded note.');
		expectFragmentsResolve(html);
	});

	it('leave image and file embeds as they were', () => {
		expect(renderNote('![[photo.png]]', options)).toBe(
			'<p>!<span class="wikilink-missing" title="">photo.png</span></p>'
		);
	});
});

describe('link targets', () => {
	it('lists every target the renderer will ask for, embeds apart', () => {
		const targets = noteLinkTargets(
			'[[Plan]] ![[Goals#Part]] [x](../Other.md) `[[Code]]` %%[[Hidden]]%%',
			'Work/Here'
		);
		expect(targets.embeds).toEqual(['Goals']);
		expect(targets.links).toEqual(expect.arrayContaining(['Plan', 'Goals', 'Other.md']));
		expect(targets.links).not.toContain('Code');
		expect(targets.links).not.toContain('Hidden');
	});

	it('come out the same from the parts a write stores, for every place of the note', () => {
		const notes = [
			'[[Plan]] ![[Goals#Part]] [x](../Other.md) `[[Code]]` %%[[Hidden]]%%',
			'# Title [[In heading]]\n\nText [a](Same.md) [b](./Sub/Deep%20note.md#Part) [c](#Local)',
			'---\ntitle: T\n---\n# T\n\n[[A]] [[A|alias]] [[B#h]] ![[C]] ![[C]] ![[photo.png]]',
			'> [!note] [[In callout]]\n> ![[Embedded]]\n\n- [ ] [[Task]] [x](../../Up.md)',
			'[x](https://example.com) [y](/abs.md) [z](?q) [w](mailto:a@b.c) ![i](pic.png)',
			'$[[Math]]$ ==[[Mark]]== ^[[[Footnote]]] [x [[Inside]]](Missing.md)',
			'| a | b |\n| - | - |\n| [[Cell\\|alias]] | [t](Table.md) |',
			'[ref]: Ref.md\n\n[r][ref] [[Plain]] <u>[[Html]]</u>'
		];
		const places = ['Here.md', 'Work/Here.md', 'Work/Deep/Here.md', '@share/Folder/Here.md'];
		for (const note of notes) {
			const title = analyzeNote(note, 'Here.md').title;
			const parts = noteTargetParts(note, title);
			for (const place of places) {
				// An embedded note shows its leading heading, a page with its title leaves it out.
				expect(targetsAt(parts, place)).toEqual(noteLinkTargets(note, place));
				expect(targetsAt(parts, place, title)).toEqual(noteLinkTargets(note, place, { title }));
			}
		}
		expect(noteTargetParts(notes[1]).wikilinks).toContain('In heading');
		expect(noteTargetParts(notes[1]).paths).toEqual(['Same.md', './Sub/Deep note.md']);
	});

	it('keep the targets of the heading that holds the title apart from the rest', () => {
		const note = '# Plan [[Head]] [h](Head.md)\n\n[[Body]] [b](Body.md)';
		const title = analyzeNote(note, 'Here.md').title;
		const parts = noteTargetParts(note, title);
		expect(parts).toEqual({
			wikilinks: ['Body'],
			embeds: [],
			paths: ['Body.md'],
			lead: { heading: title, wikilinks: ['Head'], embeds: [], paths: ['Head.md'] }
		});
		const page = targetsAt(parts, 'Here.md', title);
		expect(page.links).toEqual(['Body.md', 'Body']);
		// Another title leaves the heading in the page, and the note's embeds show it.
		expect(targetsAt(parts, 'Here.md', 'Other').links).toEqual([
			'Head.md',
			'Body.md',
			'Head',
			'Body'
		]);
		expect(targetsAt(parts, 'Here.md').links).toEqual(['Head.md', 'Body.md', 'Head', 'Body']);
		// A heading with no targets, or that is not the title, adds nothing.
		expect(noteTargetParts('# Plan\n\n[[Body]]', 'Plan').lead).toBeUndefined();
		expect(noteTargetParts(note, 'Other').lead).toBeUndefined();
	});
});

describe('documents (legal and docs pages, emails)', () => {
	it('keep the rendering they always had', () => {
		const html = renderNote('Line one\nline two ==x== <u>u</u> #tag', {
			resolveLink: () => null,
			flavour: 'document',
			words
		});
		expect(html).toBe('<p>Line one\nline two ==x== u #tag</p>');
	});
});

/** No two elements of the HTML share an id. */
function expectUniqueIds(html: string) {
	const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
	expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
}

/** Embeddable notes by name; `onResolve` hears each link a note's own text asks to resolve. */
function notesWith(notes: Record<string, string>, onResolve: (note: string) => void = () => {}) {
	function embed(target: string): EmbeddedNote | null {
		if (!(target in notes)) return null;
		return {
			path: target,
			href: `/notes/${target}`,
			content: notes[target],
			resolveLink: (t) => {
				onResolve(target);
				return t in notes ? `/notes/${t}` : null;
			},
			embed
		};
	}
	return { ...options, resolveLink: (t: string) => (t in notes ? `/notes/${t}` : null), embed };
}

describe('time: no input makes a render slow', () => {
	/** Renders `markdown` and fails when it takes longer than a CI machine ever needs. */
	function renderFast(markdown: string, limit = 3000): string {
		const start = performance.now();
		const html = renderNote(markdown, options);
		expect(performance.now() - start).toBeLessThan(limit);
		return html;
	}

	/** The same for the link targets, which the page collects before rendering. */
	function targetsFast(markdown: string, limit = 3000) {
		const start = performance.now();
		const targets = noteLinkTargets(markdown, 'Here.md');
		expect(performance.now() - start).toBeLessThan(limit);
		return targets;
	}

	/** About 250 KB of `unit`, the size of a long note, or another size in KB. */
	function fill(unit: string, before = '', kilobytes = 250): string {
		return before + unit.repeat(Math.floor((kilobytes * 1024 - before.length) / unit.length));
	}

	// Each case below took from 3 s to minutes at this size, or threw, before its fix.

	it('reads unclosed inline footnotes once (more than 100 s before)', () => {
		// `^[[`: no two pieces of plain text touch, so micromark's own merging of them, which
		// is slow on some long paragraphs, does not hide what this case measures.
		const html = renderFast(fill('^[['));
		expect(html).toContain('^[[^[[');
		expect(html).not.toContain('data-footnote-ref');
		expect(targetsFast(fill('^[[')).links).toEqual([]);
	});

	it('reads unclosed inline footnotes between text in time that grows with the note (some 40 times plain text or more before)', () => {
		// A ratio to plain text of the same size holds on a slow runner too: the cases render
		// 5 to 10 times slower than plain text. Before their fix the first three took some 40 to
		// 75 times as long at this size, half a long note.
		const half = (unit: string) => fill(unit, '', 125);
		const plain = half('abcd');
		const time = (markdown: string) => {
			const start = performance.now();
			renderNote(markdown, options);
			return performance.now() - start;
		};
		const base = Math.min(time(plain), time(plain));
		for (const unit of ['^[x ', 'x ^[', '^[a [b', '^[']) {
			expect(time(half(unit)) / base, unit).toBeLessThan(30);
		}
		expect(renderNote('x ^[a ^[b] c', options).match(/data-footnote-ref/g)).toHaveLength(1);
	});

	it('reads inline constructs in time linear in the size of the note', () => {
		/**
		 * The reader's parse with its syntax, and the note analysis: where a scan that grows faster
		 * than the text shows first, before the steps after them add their own linear time.
		 */
		const time = (markdown: string) => {
			const start = performance.now();
			noteLinkTargets(markdown, 'Here.md');
			analyzeNote(markdown, 'Here.md');
			return performance.now() - start;
		};
		/** Four times the text takes about four times as long in linear time, sixteen in square. */
		const ratio = (row: Row, runs: number) => {
			let small = Infinity;
			let large = Infinity;
			for (let run = 0; run < runs; run++) {
				small = Math.min(small, time(rowText(row, 8)));
				large = Math.min(large, time(rowText(row, 32)));
			}
			return large / Math.max(small, 5);
		};
		// A ratio over the bound is measured again, so that a pause of the runner does not fail it.
		// `node scripts/inline-linearity.ts` measures every construct at larger sizes.
		const slow = SAMPLE_ROWS.filter((row) => ratio(row, 2) > 8 && ratio(row, 3) > 8);
		expect(slow).toEqual([]);
	}, 60_000);

	it('turns trees of many inline nodes into HTML in time linear in their size', () => {
		const ids = (count: number) => Array.from({ length: count }, (_, i) => `n${i}`);
		/** A paragraph of `count` nodes of one kind, with what they need after it. */
		const trees: Record<string, (count: number) => Root> = {
			text: (count) => paragraph(ids(count).map((id) => ({ type: 'text', value: `${id} ` }))),
			emphasis: (count) =>
				paragraph(
					ids(count).map((id) => ({ type: 'emphasis', children: [{ type: 'text', value: id }] }))
				),
			link: (count) =>
				paragraph(
					ids(count).map((id) => ({
						type: 'link',
						url: `#${id}`,
						children: [{ type: 'text', value: id }]
					}))
				),
			inlineCode: (count) => paragraph(ids(count).map((id) => ({ type: 'inlineCode', value: id }))),
			footnoteReference: (count) => ({
				type: 'root',
				children: [
					...paragraph(
						ids(count).map((id) => ({ type: 'footnoteReference', identifier: id, label: id }))
					).children,
					...ids(count).map((id) => ({
						type: 'footnoteDefinition' as const,
						identifier: id,
						label: id,
						children: []
					}))
				]
			})
		};
		function paragraph(children: PhrasingContent[]): Root {
			return { type: 'root', children: [{ type: 'paragraph', children }] };
		}
		const time = (tree: Root) => {
			const processor = unified().use(remarkRehype, { handlers: { footnoteReference } });
			const start = performance.now();
			processor.runSync(tree);
			return performance.now() - start;
		};
		// 4 times as many nodes take about 4 times as long; measured again over the bound.
		const ratio = (make: (count: number) => Root) =>
			time(make(40_000)) / Math.max(Math.min(time(make(10_000)), time(make(10_000))), 5);
		const slow = Object.entries(trees)
			.filter(([, make]) => ratio(make) > 8 && ratio(make) > 8)
			.map(([kind]) => kind);
		expect(slow).toEqual([]);
	});

	it('keeps inline footnotes with brackets inside them, nested ones and a depth limit', () => {
		const html = renderNote('One^[a [b] c] two^[x ^[y] z] three', options);
		expect(html).toContain('a [b] c');
		expect(html.match(/data-footnote-ref/g)).toHaveLength(3);
		const deep = renderNote(`a${'^['.repeat(6)}b${']'.repeat(6)}`, options);
		expect(deep.match(/data-footnote-ref/g)).toHaveLength(4);
		expect(deep).toContain('^[^[b]]');
		const open = renderNote('Open ^[a ^[b] and ^[c', options);
		expect(open.match(/data-footnote-ref/g)).toHaveLength(1);
		expect(open).toContain('Open ^[a');
		expect(open).toContain('and ^[c');
		const escaped = renderNote('\\^[a] ^^[b] `^[c]`', options);
		expect(escaped.match(/data-footnote-ref/g)).toHaveLength(1);
		expect(escaped).toContain('^[a] ^<sup>');
	});

	it('matches the tags of a block of HTML once (24 s before)', () => {
		const html = renderFast(fill('<a ', '<div>\n'));
		expect(html).toContain('&#x3C;div>');
		expect(targetsFast(fill('<a ', '<div>\n')).links).toEqual([]);
	});

	it('looks for the end of an HTML comment once (3.3 s before)', () => {
		const html = renderFast(fill('<!-- a ', '<div>\n'));
		expect(html).toContain('&#x3C;!-- a');
		expect(renderNote('<div>\n<!-- hidden --> shown <!-- open', options)).toBe(
			'<p>&#x3C;div><br>\nshown &#x3C;!-- open</p>'
		);
	});

	it('walks the code spans once when it hides comments (3.5 s before)', () => {
		const text = fill('`a` %% ');
		const tree = unified().use(remarkParse).parse(text);
		const start = performance.now();
		const stripped = withoutComments(tree, text);
		expect(performance.now() - start).toBeLessThan(500);
		expect(stripped?.startsWith('`a`  `a` ')).toBe(true);
		expect(stripped).not.toContain('%%');
		expect(renderFast(text)).toContain('<code>a</code>');
		expect(renderNote('`%%` a %%hidden%% b', options)).toBe('<p><code>%%</code> a  b</p>');
	});

	// The check is that it renders at all. This input is slow everywhere (about 2 s here, 7 s on a
	// CI runner), so the bounds leave room for a slow runner.
	it('renders a long paragraph of short lines (the call stack overflowed before)', () => {
		const lines = renderFast(fill('a\n'), 15_000);
		expect(lines.match(/<br>/g)?.length).toBeGreaterThan(100_000);
		expect(targetsFast(fill('a\n'), 15_000).links).toEqual([]);
		expect(renderNote('a\nb\r\nc [x\ny](https://e.example)', options)).toBe(
			`<p>a<br>\nb<br>\nc ${siteLink('https://e.example', 'x<br>\ny')}</p>`
		);
	}, 30_000);

	it('trims the words beside an embed once (about 14 s before)', () => {
		const box: EmbeddedNote = {
			path: 'Box.md',
			href: '/notes/Box.md',
			content: 'boxed',
			resolveLink: () => null
		};
		const start = performance.now();
		const html = renderNote(`![[Box]]${' '.repeat(250 * 1024)}x`, { ...options, embed: () => box });
		expect(performance.now() - start).toBeLessThan(3000);
		expect(html).toContain('<p>boxed</p>');
		expect(html).toContain('<p>x</p>');
	});

	it('stops an unclosed wikilink or embed at the next one (17 s and 39 s before)', () => {
		const links = renderFast(fill('[[a '));
		expect(links).toContain('[[a [[a');
		const embeds = renderFast(fill('![[a '));
		expect(embeds).toContain('![[a ![[a');
		expect(targetsFast(fill('[[a ')).links).toEqual([]);
		expect(targetsFast(fill('![[a ')).embeds).toEqual([]);
		const start = performance.now();
		expect(analyzeNote(fill('[[a ')).links).toEqual([]);
		expect(performance.now() - start).toBeLessThan(3000);
	}, 30_000);

	it('draws a bounded number of many formulas (2.3 s and 12 MB of HTML before)', () => {
		const html = renderFast(fill('$x$ '));
		expect(html.match(/<math /g)).toHaveLength(MAX_FORMULAS);
		expect(html.length).toBeLessThan(5_000_000);
	});

	it('reads a paragraph of unclosed dollars once, whatever its length', () => {
		const html = renderFast('Prices $5 and '.repeat(8600));
		expect(html).toContain('Prices $5 and Prices $5 and');
		expect(html).not.toContain('katex');
	});

	it('still finds math after dollars that never closed, and in the next paragraph', () => {
		const html = renderNote('Cost $5 and $6 to $7 done\n\nArea $y^2$ here', options);
		expect(html).toContain('<p>Cost $5 and $6 to $7 done</p>');
		expect(html).toContain('<msup><mi>y</mi><mn>2</mn></msup>');
		expect(html.match(/class="katex"/g)).toHaveLength(1);
	});

	it('walks the tags of a long paragraph once', () => {
		const html = renderFast('#t '.repeat(80_000));
		expect(html.match(/class="note-tag"/g)).toHaveLength(80_000);
	});

	it('keeps tags out of the wikilinks they stand in', () => {
		const html = renderNote('[[Note #a]] #t [[Other #b]] #u [[ #c]] #v', {
			...options,
			resolveLink: (t) => `/notes/${t}`
		});
		expect(html.match(/class="note-tag"/g)).toHaveLength(3);
		expect(html).toContain('<span class="note-tag">#t</span>');
		expect(html).toContain('<span class="note-tag">#u</span>');
		expect(html).not.toContain('<span class="note-tag">#a</span>');
	});

	it('shows allowed HTML nested very deep as text past a depth, and keeps every word', () => {
		const html = renderFast(`${'<span>'.repeat(2000)}deep${'</span>'.repeat(2000)}`);
		expect(html).toContain('deep');
		expect(html).toContain('&#x3C;span>');
		expect(html).toContain('&#x3C;/span>');
		expect(html.match(/<span>/g)?.length).toBeLessThanOrEqual(50);
	});
});

describe('comments and front matter', () => {
	it('leaves a %% in the front matter alone', () => {
		expect(renderNote('---\ntitle: 50%% off\n---\n\nVisible body', options)).toBe(
			'<p>Visible body</p>'
		);
		expect(renderNote('---\ntitle: 50%% off\n---\n\nA %%hidden%% word', options)).toBe(
			'<p>A  word</p>'
		);
	});

	it('reads front matter much larger than its text as empty', () => {
		expect(analyzeNote('---\na: &v one\nb: *v\n---\nText', 'A.md').frontmatter).toEqual({
			a: 'one',
			b: 'one'
		});
		// The parse result is stubbed: the guard looks only at the size of what the parse gave.
		const text = '---\na: 1\n---\nText';
		vi.mocked(parseYaml).mockReturnValueOnce({ a: 'x'.repeat(2000) });
		expect(analyzeNote(text, 'A.md').frontmatter).toEqual({});
		// Twice the text plus 1 KB is the limit: a value below it stays.
		vi.mocked(parseYaml).mockReturnValueOnce({ a: 'x'.repeat(1000) });
		expect(analyzeNote(text, 'A.md').frontmatter).toEqual({ a: 'x'.repeat(1000) });
		const own = `---\na: ${'x'.repeat(3000)}\n---\nText`;
		expect(analyzeNote(own, 'A.md').frontmatter).toEqual({ a: 'x'.repeat(3000) });
	});
});

describe('embedded notes stay apart from their host', () => {
	const links = {
		...options,
		resolveLink: (t: string) => `/notes/${t}`
	};

	it('keep their link definitions to themselves', () => {
		const html = renderNote(
			'Host [a][x] and [c][onlyembed]\n\n![[Emb]]\n\n[x]: https://host.example',
			notesWith({
				Emb: 'Embedded [b][x]\n\n[x]: https://evil.example\n\n[onlyembed]: https://other.example'
			})
		);
		expect(html).toContain(`Host ${siteLink('https://host.example', 'a')}`);
		expect(html).toContain(`Embedded ${siteLink('https://evil.example', 'b')}`);
		expect(html).toContain('[c][onlyembed]');
		expect(html).not.toContain('href="https://other.example"');
	});

	it('keep their heading ids out of the host: [[#Intro]] opens the host heading', () => {
		const html = renderNote(
			'![[Emb]]\n\n## Intro\n\nHost.\n\n[[#Intro]] [same](#Intro)',
			notesWith({ Emb: '## Intro\n\nEmbedded.\n\n## Intro\n\nAgain.' })
		);
		expect(html).toMatch(/<h2 id="user-content-h-intro">Intro<\/h2>\s*<p>Host\./);
		expect(html.match(/id="user-content-h-intro"/g)).toHaveLength(1);
		expect(html).toContain('<a href="#user-content-h-intro" class="wikilink">Intro</a>');
		expect(html).toContain('<a href="#user-content-h-intro">same</a>');
		expectUniqueIds(html);
		expectFragmentsResolve(html);
	});

	it('keep their block ids out of the host, and the host block is the one links open', () => {
		const html = renderNote(
			'Host para ^same\n\n![[Emb]]\n\n![[Emb#^same]]\n\n[[#^same]]',
			notesWith({ Emb: 'Embedded para ^same' })
		);
		expect(html).toContain('<p id="user-content-^same">Host para</p>');
		expect(html.match(/id="user-content-\^same"/g)).toHaveLength(1);
		expect(html.match(/Embedded para/g)).toHaveLength(2);
		expectUniqueIds(html);
		expectFragmentsResolve(html);
	});

	it('keep unique ids when the same note is shown again and again', () => {
		const html = renderNote(
			'![[Emb]]\n\n![[Emb]]\n\n![[Emb]]',
			notesWith({ Emb: '## Part\n\nText[^1] ^blk\n\n[^1]: Note' })
		);
		expect(html.match(/class="note-embed"/g)).toHaveLength(3);
		expectUniqueIds(html);
		expectFragmentsResolve(html);
	});

	it('give headings ids that no footnote can share', () => {
		const html = renderNote(
			'# fn-1\n\n## Footnote label\n\nText[^1]\n\n[^1]: Note\n\n[[#fn-1]] [[#Footnote label]]',
			links
		);
		expect(html).toContain('<h1 id="user-content-h-fn-1">fn-1</h1>');
		expect(html).toContain('id="user-content-h-footnote-label"');
		expect(html).toContain('id="user-content-fn-1"');
		expect(html).toContain('id="user-content-footnote-label"');
		expectUniqueIds(html);
		expectFragmentsResolve(html);
	});
});

describe('embed budget', () => {
	const big = 'word '.repeat(20_000);

	it('stops embedding past the text budget, as it does past the count limit', () => {
		const fits = Math.floor(MAX_EMBED_CHARS / big.length);
		const html = renderNote(
			Array.from({ length: fits + 2 }, () => '![[Big]]').join('\n\n'),
			notesWith({ Big: big })
		);
		expect(html.match(/class="note-embed"/g)).toHaveLength(fits);
		expect(html.match(/<p><a href="\/notes\/Big" class="wikilink">Big<\/a><\/p>/g)).toHaveLength(2);
	});

	it('counts what the embeds inside an embed add, each time the note is shown', () => {
		const html = renderNote(
			Array.from({ length: 6 }, () => '![[Wrapper]]').join('\n\n'),
			notesWith({ Wrapper: 'Wraps ![[Big]]', Big: big })
		);
		const fits = Math.floor(MAX_EMBED_CHARS / big.length);
		expect(html.match(/class="note-embed-title"><a href="\/notes\/Big"/g)).toHaveLength(fits);
		expect(html.match(/class="note-embed-title"><a href="\/notes\/Wrapper"/g)).toHaveLength(6);
		expect(html.length).toBeLessThan(MAX_EMBED_CHARS * 2);
	});

	it('processes an embedded note once per page, however often it is shown', () => {
		let processed = 0;
		const html = renderNote(
			Array.from({ length: 5 }, () => '![[Small]]').join('\n\n'),
			notesWith({ Small: 'See [[Other]] and a note[^1].\n\n[^1]: Text.' }, () => processed++)
		);
		expect(html.match(/class="note-embed"/g)).toHaveLength(5);
		expect(processed).toBe(1);
		expectUniqueIds(html);
		expectFragmentsResolve(html);
	});
});
