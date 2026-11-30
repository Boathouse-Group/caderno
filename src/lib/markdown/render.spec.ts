import { describe, expect, it } from 'vitest';
import { noteLinkTargets, renderNote, type EmbeddedNote } from './render';

const options = { resolveLink: () => null, imageLabel: 'External image not shown' };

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

	it('keep markdown links from opening new tabs or dropping the referrer on their own', () => {
		const html = renderNote('[site](https://example.com)', options);
		expect(html).toBe('<p><a href="https://example.com">site</a></p>');
	});

	it('stay as images where asked (emails the company writes)', () => {
		const html = renderNote('![Logo](https://example.com/logo.png)', {
			resolveLink: () => null,
			images: 'keep'
		});
		expect(html).toContain('<img src="https://example.com/logo.png" alt="Logo">');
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
			flavour: 'document'
		});
		expect(html).toContain('id="user-content-fn-1"');
		expect(html).not.toContain('user-content-user-content-');
		expectFragmentsResolve(html);
	});

	it('say their words in the language asked for, in notes and documents', () => {
		const md = 'Text[^1] and again[^1].\n\n[^1]: The note.';
		for (const flavour of ['note', 'document'] as const) {
			const pt = renderNote(md, { ...options, flavour, locale: 'pt-pt' });
			expect(pt, flavour).toContain('id="user-content-footnote-label">Notas de rodapé</h2>');
			expect(pt, flavour).toContain('aria-label="Voltar à referência 1"');
			expect(pt, flavour).toContain('aria-label="Voltar à referência 1-2"');
			const en = renderNote(md, { ...options, flavour, locale: 'en' });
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
		expect(html).toContain('<h2 id="user-content-my-heading">My Heading</h2>');
		expect(html).toContain(
			'<a href="/notes/Note#user-content-my-heading" class="wikilink">Note › My Heading</a>'
		);
		expect(html).toContain('<a href="#user-content-my-heading" class="wikilink">My Heading</a>');
		expect(html).toContain(
			'<a href="/notes/Note#user-content-sub-part" class="wikilink">alias</a>'
		);
		expect(html).toContain('<a href="#user-content-my-heading">same</a>');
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
		expect(html).toContain('<a href="/notes/Projects/Plan#user-content-goals">top</a>');
		expect(asked).toContain('Work/Notes/Projects/Plan.md');
		expect(html).toContain('<span class="wikilink-missing" title="">missing</span>');
		expect(html).toContain('<a href="https://example.com">site</a>');
		expect(html).toContain('<a href="mailto:a@example.com">mail</a>');
	});

	it('shows inline tags as tag chips, never in code or link text', () => {
		const html = renderNote(
			'A #tag, a #nested/tag and (#paren) but not a#b, `#code` or [#link](https://x.example)',
			options
		);
		expect(html).toContain('<span class="tag">#tag</span>');
		expect(html).toContain('<span class="tag">#nested/tag</span>');
		expect(html).toContain('(<span class="tag">#paren</span>)');
		expect(html).toContain('not a#b');
		expect(html).toContain('<code>#code</code>');
		expect(html).toContain('<a href="https://x.example">#link</a>');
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
		Notes: 'Has a footnote[^1].\n\n[^1]: Embedded note.'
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
		expect(block).toContain('<p id="user-content-^goal1">Grow</p>');
		expect(block).not.toContain('Deep.');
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
});

describe('documents (legal and docs pages, emails)', () => {
	it('keep the rendering they always had', () => {
		const html = renderNote('Line one\nline two ==x== <u>u</u> #tag', {
			resolveLink: () => null,
			flavour: 'document'
		});
		expect(html).toBe('<p>Line one\nline two ==x== u #tag</p>');
	});
});
