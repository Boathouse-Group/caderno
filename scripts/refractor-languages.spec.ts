import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { refractorLanguagesTable } from './browser-renderer.ts';

const SCRIPT = fileURLToPath(new URL('./refractor-languages.ts', import.meta.url));

/**
 * The hooks of `refractor/all`, by language, in the order they register. The closures count on
 * them (`TYPE_HOOKS` and `JS_TEMPLATE_LANGUAGES` in refractor-languages.ts): a new refractor
 * that changes them needs a new look at what each hook acts on.
 */
const HOOKS = [
	'markup:wrap',
	'markdown:after-tokenize',
	'markdown:wrap',
	'asciidoc:wrap',
	'django:before-tokenize',
	'django:after-tokenize',
	'django:before-tokenize',
	'django:after-tokenize',
	'ejs:before-tokenize',
	'ejs:after-tokenize',
	'etlua:before-tokenize',
	'etlua:after-tokenize',
	'erb:before-tokenize',
	'erb:after-tokenize',
	'ftl:before-tokenize',
	'ftl:after-tokenize',
	'graphql:after-tokenize',
	'handlebars:before-tokenize',
	'handlebars:after-tokenize',
	'php:before-tokenize',
	'php:after-tokenize',
	'js-templates:after-tokenize',
	'latte:before-tokenize',
	'latte:after-tokenize',
	'liquid:before-tokenize',
	'liquid:after-tokenize',
	'naniscript:after-tokenize',
	'twig:before-tokenize',
	'twig:after-tokenize',
	'jsx:after-tokenize',
	'smarty:before-tokenize',
	'smarty:after-tokenize',
	'soy:before-tokenize',
	'soy:after-tokenize',
	'tt2:before-tokenize',
	'tt2:after-tokenize',
	'xquery:after-tokenize'
];

describe("the browser renderer's Prism languages", () => {
	it('are closed, and give the grammars and the colours of refractor/all, alone and in unions', async () => {
		const { stdout } = await promisify(execFile)(process.execPath, [SCRIPT, '--verify']);
		const { hooks, problems } = JSON.parse(stdout) as { hooks: string[]; problems: string[] };
		expect(problems).toEqual([]);
		expect(hooks).toEqual(HOOKS);
	}, 60_000);

	it('load a language alone when nothing changes it, and with what changes it otherwise', async () => {
		const { order, aliases, closures } = await refractorLanguagesTable();
		const closure = (name: string) =>
			(closures[name] ?? [order.indexOf(name)]).map((i) => order[i]);
		expect(order).toHaveLength(new Set(order).size);
		expect(aliases.js).toBe('javascript');
		expect(closure('python')).toEqual(['python']);
		expect(closure('css')).toEqual(expect.arrayContaining(['markup', 'css', 'css-extras']));
		// JavaScript changes the base of C-like languages, js-extras changes JavaScript.
		expect(closure('c')).toEqual(expect.arrayContaining(['clike', 'javascript', 'js-extras', 'c']));
		expect(closure('typescript')).toContain('js-templates');
	}, 60_000);
});
