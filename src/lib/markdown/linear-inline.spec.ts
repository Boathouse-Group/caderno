import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import { remarkHighlightMark } from 'remark-highlight-mark';
import { remarkObsidianSyntax } from './obsidian';
import { remarkLinearInline, STRIKETHROUGH_MIN } from './linear-inline';

/**
 * The extension must read every input as micromark and its extensions do: the same tree, with
 * the same positions. Generated inputs from the characters these constructs react to are
 * parsed with and without it, with the reader's extensions and with the note analysis's.
 */

const SEED = 0x11ea_0073;

const PIECES = [
	...'*_~=*_~=[]()!^`\\$<>|#. ,a\n',
	'b',
	'é',
	'**',
	'__',
	'~~',
	'==',
	'***',
	'___',
	'[a](b)',
	'[[',
	']]',
	'![',
	'^[',
	'[^1]',
	'\\*',
	'<b>',
	'a@b.c',
	'_a@b.c',
	'www.a.b',
	'http://a.b/c',
	'https://a',
	'h',
	'w',
	'](b)',
	'[a]',
	'> ',
	'- ',
	'| a |\n| - |\n'
];

/** mulberry32: a small seeded generator, the same sequence on every runner. */
function random(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
	};
}

function generate(seed: number, count: number, max: number): string[] {
	const next = random(seed);
	const inputs: string[] = [];
	for (let i = 0; i < count; i++) {
		const length = 1 + Math.floor(next() * max);
		let text = '';
		for (let j = 0; j < length; j++) text += PIECES[Math.floor(next() * PIECES.length)];
		inputs.push(text);
	}
	return inputs;
}

const INPUTS = [...generate(SEED, 12_000, 24), ...generate(SEED + 1, 300, 300)];

/** The reader's extensions, or the note analysis's (no highlights, no Obsidian syntax). */
function parser(reader: boolean, linear: boolean): { parse(markdown: string): unknown } {
	const processor = unified().use(remarkParse).use(remarkGfm);
	if (reader) processor.use(remarkHighlightMark).use(remarkObsidianSyntax);
	if (linear) processor.use(remarkLinearInline);
	return processor;
}

function differences(reader: boolean): string[] {
	const theirs = parser(reader, false);
	const ours = parser(reader, true);
	const found: string[] = [];
	for (const [index, markdown] of INPUTS.entries()) {
		if (JSON.stringify(ours.parse(markdown)) !== JSON.stringify(theirs.parse(markdown))) {
			found.push(`input ${index}: ${JSON.stringify(markdown)}`);
		}
	}
	return found;
}

/** The version of the package `name` that the module at `from` imports, and where it is. */
function installed(name: string, from: string): { version: string; from: string } {
	let dir = dirname(createRequire(from).resolve(name));
	for (;;) {
		const file = join(dir, 'package.json');
		if (existsSync(file)) {
			const pkg = JSON.parse(readFileSync(file, 'utf8')) as { name: string; version: string };
			if (pkg.name === name) return { version: pkg.version, from: pathToFileURL(file).href };
		}
		if (dirname(dir) === dir) throw new Error(`${name} not found`);
		dir = dirname(dir);
	}
}

describe('the inline constructs of linear-inline.ts', () => {
	it('give the same trees as micromark, with the reader’s extensions', () => {
		expect(differences(true).slice(0, 5)).toEqual([]);
	});

	it('give the same trees as micromark, with the note analysis’s extensions', () => {
		expect(differences(false).slice(0, 5)).toEqual([]);
	});

	it('give the same trees in the production build of micromark', () => {
		// Vitest resolves the development build; a child `node` with the default conditions
		// loads the build the server runs.
		const modules = ['./obsidian.ts', './linear-inline.ts'].map(
			(path) => new URL(path, import.meta.url).href
		);
		const inputs = INPUTS.slice(0, 3000);
		const script = `
			import { unified } from 'unified';
			import remarkParse from 'remark-parse';
			import remarkGfm from 'remark-gfm';
			import { remarkHighlightMark } from 'remark-highlight-mark';
			const { remarkObsidianSyntax } = await import(${JSON.stringify(modules[0])});
			const { remarkLinearInline } = await import(${JSON.stringify(modules[1])});
			const base = () => unified().use(remarkParse).use(remarkGfm).use(remarkHighlightMark).use(remarkObsidianSyntax);
			const theirs = base();
			const ours = base().use(remarkLinearInline);
			const inputs = ${JSON.stringify(inputs)};
			const different = inputs.filter((markdown) => JSON.stringify(ours.parse(markdown)) !== JSON.stringify(theirs.parse(markdown)));
			process.stdout.write(JSON.stringify(different.slice(0, 5)));
		`;
		const env = { ...process.env };
		delete env.NODE_OPTIONS;
		const child = spawnSync(
			process.execPath,
			['--no-warnings', '--input-type=module', '--eval', script],
			{
				cwd: fileURLToPath(new URL('../../..', import.meta.url)),
				env,
				timeout: 60_000,
				encoding: 'utf8'
			}
		);
		expect(child.error).toBeUndefined();
		expect(child.stderr).toBe('');
		expect(JSON.parse(child.stdout)).toEqual([]);
	}, 90_000);

	it('keep each construct where micromark puts it', () => {
		const ours = parser(true, true);
		const text = JSON.stringify(
			ours.parse('*a* **b** ~~c~~ ==d== _e_ ***f*** `g` www.a.b a@b.co [x http://a.b')
		);
		for (const type of ['emphasis', 'strong', 'delete', 'highlight', 'inlineCode', 'link']) {
			expect(text).toContain(`"type":"${type}"`);
		}
	});

	it('follow the versions of micromark and its extensions they were written for', () => {
		// A new version may change how these constructs read: read linear-inline.ts again, then
		// change the versions here and in its header.
		const here = import.meta.url;
		const micromark = installed(
			'micromark',
			installed('mdast-util-from-markdown', installed('remark-parse', here).from).from
		);
		const gfm = installed('micromark-extension-gfm', installed('remark-gfm', here).from);
		const highlight = installed('remark-highlight-mark', here);
		expect({
			micromark: micromark.version,
			core: installed('micromark-core-commonmark', micromark.from).version,
			strikethrough: installed('micromark-extension-gfm-strikethrough', gfm.from).version,
			autolink: installed('micromark-extension-gfm-autolink-literal', gfm.from).version,
			highlight: installed('micromark-extension-highlight-mark', highlight.from).version
		}).toEqual({
			micromark: '4.0.3',
			core: '2.0.4',
			strikethrough: '2.1.0',
			autolink: '2.1.0',
			highlight: '1.2.0'
		});
	});

	it('read a single `~` as GFM does without options, as every parser here sets it', () => {
		expect(STRIKETHROUGH_MIN).toBe(1);
		expect(JSON.stringify(parser(false, false).parse('~a~'))).toContain('"type":"delete"');
		for (const file of ['./extract.ts', './plain.ts', './render.ts']) {
			const source = readFileSync(new URL(file, import.meta.url), 'utf8');
			expect(source, file).toContain('.use(remarkGfm)');
			expect(source, file).not.toMatch(/\.use\(\s*remarkGfm\s*,/);
		}
	});
});
