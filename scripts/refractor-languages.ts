/**
 * Which Prism languages the browser's renderer registers for a code block (decision 0149).
 *
 * The server registers every language of refractor at once (`refractor/all`), and some
 * languages change others when they register: CSS and JavaScript add themselves to HTML,
 * `js-extras` changes JavaScript, JavaScript changes the base grammar of C-like languages, and a
 * language may copy another one that is already registered. A language registered alone can
 * therefore colour code differently. The browser loads, for each language, its closure: the
 * languages it imports, the ones that change any language of the closure, the ones whose grammar
 * the closure reaches or reads while it registers, and the ones whose hooks act on its tokens.
 * It registers them in the order of `refractor/all`, from an empty registry.
 *
 * Each closure is checked: it holds the closure of each of its languages, the grammar of the
 * language, after its closure registers from an empty registry, equals its grammar after
 * `refractor/all` (a structural hash), and each language of the closure colours a sample of mixed
 * languages as it does after `refractor/all`. The last check catches a hook that changes.
 *
 *   node scripts/refractor-languages.ts            prints the table (JSON)
 *   node scripts/refractor-languages.ts --verify   prints the checks (JSON)
 *
 * It changes refractor's one registry, so it runs in a process of its own: the Vite plugin
 * that serves the table (`scripts/browser-renderer.ts`) and the test both start it.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { Refractor, Syntax } from 'refractor/core';

export interface RefractorLanguages {
	/** Every language, in the order `refractor/all` registers them. */
	order: string[];
	/** Each alias, and the language it names. */
	aliases: Record<string, string>;
	/** The closure of each language that needs more than itself, as indexes into `order`. */
	closures: Record<string, number[]>;
	/** The highlight hooks, as `language:hook`, in the order they run. */
	hooks: string[];
}

type Hook = (env: unknown) => void;
type Prism = Refractor & {
	hooks: { all: Record<string, Hook[]>; add(name: string, hook: Hook): void };
};

/**
 * Hooks that act on any language whose tokens have a type: `markup` and `asciidoc` give an
 * `entity` its title, `markdown` colours the code inside a `code-block`, and `naniscript`
 * checks the brackets of a `generic-text`. The other hooks check the language they run for.
 */
const TYPE_HOOKS: Record<string, string> = {
	entity: 'markup',
	'code-block': 'markdown',
	'generic-text': 'naniscript'
};

/** `js-templates` colours the template strings of these languages. */
const JS_TEMPLATE_LANGUAGES = ['javascript', 'typescript', 'jsx', 'tsx'];

const require = createRequire(import.meta.url);
const libAll = require.resolve('refractor/all');
const langDir = path.join(path.dirname(libAll), '..', 'lang');

async function load(): Promise<{ prism: Prism; order: string[]; syntaxes: Map<string, Syntax> }> {
	const order = [
		...readFileSync(libAll, 'utf8').matchAll(/^import \w+ from '\.\.\/lang\/([\w-]+)\.js'/gm)
	].map((match) => match[1]);
	const core = (await import(pathToFileURL(path.join(path.dirname(libAll), 'core.js')).href)) as {
		refractor: Prism;
	};
	const syntaxes = new Map<string, Syntax>();
	for (const name of order) {
		const module = (await import(pathToFileURL(path.join(langDir, `${name}.js`)).href)) as {
			default: Syntax;
		};
		syntaxes.set(name, module.default);
	}
	return { prism: core.refractor, order, syntaxes };
}

/** A structural hash of everything an object reaches, cut at cycles. */
function hasher(): (value: unknown) => string {
	const memo = new Map<object, string>();
	const open = new Set<object>();
	const hash = (value: unknown): string => {
		if (typeof value === 'function') return `f:${String(value).length}:${value.name}`;
		if (value === null || typeof value !== 'object') return `${typeof value}:${String(value)}`;
		if (value instanceof RegExp) return `r:${value.source}/${value.flags}`;
		const known = memo.get(value);
		if (known) return known;
		if (open.has(value)) return 'cycle';
		open.add(value);
		const text = Array.isArray(value)
			? `[${value.map(hash).join(',')}]`
			: `{${Object.entries(value)
					.map(([key, item]) => `${key}=${hash(item)}`)
					.join(',')}}`;
		open.delete(value);
		let h = 0;
		for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
		const result = `#${h.toString(36)}:${text.length}`;
		memo.set(value, result);
		return result;
	};
	return hash;
}

/** The hash of each language's grammar, each with a fresh memo: a cycle cuts the same way. */
function grammars(prism: Prism, names: Iterable<string>): Map<string, string> {
	const result = new Map<string, string>();
	for (const name of names) {
		if (Object.hasOwn(prism.languages, name)) result.set(name, hasher()(prism.languages[name]));
	}
	return result;
}

/** Every grammar object `grammar` reaches, itself included. */
function reached(grammar: unknown): Set<object> {
	const seen = new Set<object>();
	const walk = (value: unknown) => {
		if (!value || typeof value !== 'object' || value instanceof RegExp || seen.has(value)) return;
		seen.add(value);
		for (const item of Array.isArray(value) ? value : Object.values(value)) walk(item);
	};
	walk(grammar);
	return seen;
}

/** The token types a grammar can make: the keys of every grammar object it reaches. */
function tokenTypes(grammar: unknown): Set<string> {
	const types = new Set<string>();
	for (const object of reached(grammar)) {
		if (!Array.isArray(object)) for (const key of Object.keys(object)) types.add(key);
	}
	return types;
}

function emptyRegistry(prism: Prism, base: Set<string>): void {
	for (const key of Object.keys(prism.languages)) {
		if (!base.has(key)) delete prism.languages[key];
	}
	prism.hooks.all = {};
}

/**
 * Code with the constructs of many languages, to colour as each language of a closure. The hooks
 * of the languages act on what others tokenise, so a grammar that matches is not enough.
 */
const SAMPLE = [
	'const a = html`<b class="x">${1 + 1}</b>`; // note\nlet f = <A b={c}>text</A>;',
	'<div style="color: red" onclick="go()">&amp; <script>let x = 1;</script><style>a { b: c }</style></div>',
	'{% if x %}{{ y | f }}{% endif %} <% erb %> {{#each z}}{{/each}} <?php echo $v; ?> [% tt2 %]',
	'# title\n\n*em* **strong** `code` [link](http://example.org) &copy;\n\n> quote\n\n- item',
	'@Override public int f(int a) { return a; } /** doc {@link X} */',
	'#include <stdio.h>\nint main() { return 0; }\ndef g(a):\n    return a\nSELECT * FROM t WHERE a = 1;',
	'query { a { b } } fn main() { let x = 1; } entity &lt; <!-- c -->'
].join('\n');

/** The hast of `name` coloured by the registry now, or the error it throws. */
function colour(prism: Prism, name: string): string {
	try {
		return JSON.stringify(prism.highlight(SAMPLE, name));
	} catch (error) {
		return `error: ${error instanceof Error ? error.message : String(error)}`;
	}
}

/** Computes the table. Changes refractor's registry: run it in a process of its own. */
export async function refractorLanguages(): Promise<
	RefractorLanguages & { check: () => string[] }
> {
	const { prism, order, syntaxes } = await load();
	const index = new Map(order.map((name, i) => [name, i]));
	const base = new Set(Object.keys(prism.languages));
	const aliases: Record<string, string> = {};
	for (const name of order)
		for (const alias of syntaxes.get(name)?.aliases ?? []) aliases[alias] = name;
	const nameOf = (key: string) => aliases[key] ?? key;

	// What each language reads, changes and hooks while it registers after the ones before it.
	const raw = prism.languages;
	let reading: Set<string> | null = null;
	prism.languages = new Proxy(raw, {
		get(target, key, receiver) {
			if (reading && typeof key === 'string' && typeof target[key] !== 'function') reading.add(key);
			return Reflect.get(target, key, receiver) as unknown;
		}
	});
	let registering = '';
	const hooks: string[] = [];
	const addHook = prism.hooks.add.bind(prism.hooks);
	prism.hooks.add = (name, hook) => {
		hooks.push(`${registering}:${name}`);
		addHook(name, hook);
	};
	emptyRegistry(prism, base);
	const reads = new Map<string, Set<string>>();
	const writers = new Map<string, Set<string>>();
	let before = hasher();
	let hashes = new Map(
		Object.keys(prism.languages).map((key) => [key, before(prism.languages[key])])
	);
	for (const name of order) {
		const syntax = syntaxes.get(name);
		if (!syntax) continue;
		registering = name;
		reading = new Set();
		prism.register(syntax);
		reads.set(name, reading);
		reading = null;
		before = hasher();
		const after = new Map(
			Object.keys(prism.languages).map((key) => [key, before(prism.languages[key])])
		);
		for (const [key, hash] of hashes) {
			if (after.get(key) === hash) continue;
			const changed = nameOf(key);
			if (!writers.has(changed)) writers.set(changed, new Set());
			writers.get(changed)?.add(name);
		}
		hashes = after;
	}
	prism.hooks.add = addHook;
	prism.languages = raw;

	// With every language registered, as on the server.
	const owners = new Map<unknown, string>(order.map((name) => [prism.languages[name], name]));
	const reaches = new Map<string, string[]>();
	const types = new Map<string, Set<string>>();
	for (const name of order) {
		const grammar = prism.languages[name];
		reaches.set(
			name,
			[...reached(grammar)].flatMap((object) => {
				const owner = owners.get(object);
				return owner && owner !== name ? [owner] : [];
			})
		);
		types.set(name, tokenTypes(grammar));
	}
	const full = grammars(prism, order);
	const fullColours = new Map(order.map((name) => [name, colour(prism, name)]));

	// The languages each one imports: those its registration brings with it.
	const imports = new Map<string, string[]>();
	for (const name of order) {
		emptyRegistry(prism, base);
		const syntax = syntaxes.get(name);
		if (syntax) prism.register(syntax);
		imports.set(
			name,
			order.filter((other) => Object.hasOwn(prism.languages, other))
		);
	}

	const closures: Record<string, number[]> = {};
	for (const name of order) {
		const closure = new Set([name]);
		const queue = [name];
		const add = (other: string) => {
			if (!index.has(other) || closure.has(other)) return;
			closure.add(other);
			queue.push(other);
		};
		for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
			const at = index.get(next) ?? 0;
			for (const other of imports.get(next) ?? []) add(other);
			for (const other of writers.get(next) ?? []) add(other);
			for (const other of reaches.get(next) ?? []) add(other);
			// A language read while this one registered, and registered before it, may be copied.
			for (const key of reads.get(next) ?? []) {
				const other = nameOf(key);
				if ((index.get(other) ?? Infinity) < at) add(other);
			}
			for (const [type, owner] of Object.entries(TYPE_HOOKS)) {
				if (!types.get(next)?.has(type)) continue;
				// `asciidoc`'s hook does what `markup`'s does.
				if (owner === 'markup' && closure.has('asciidoc')) continue;
				add(owner);
			}
			if (JS_TEMPLATE_LANGUAGES.includes(next)) add('js-templates');
		}
		if (closure.size > 1) {
			closures[name] = [...closure].map((other) => index.get(other) ?? -1).sort((a, b) => a - b);
		}
	}

	/** Each closure, and unions of a few, against the grammars of `refractor/all`. */
	const check = (): string[] => {
		const problems: string[] = [];
		const closureOf = (name: string) =>
			(closures[name] ?? [index.get(name) ?? -1]).map((i) => order[i]);
		const registerAll = (names: Set<string>) => {
			emptyRegistry(prism, base);
			for (const name of order) {
				const syntax = syntaxes.get(name);
				if (names.has(name) && syntax) prism.register(syntax);
			}
		};
		for (const name of order) {
			const closure = closureOf(name);
			// A closure holds what each of its languages needs.
			for (const member of closure) {
				for (const other of closureOf(member)) {
					if (!closure.includes(other)) problems.push(`${name}: ${member} needs ${other}`);
				}
			}
			registerAll(new Set(closure));
			if (grammars(prism, [name]).get(name) !== full.get(name)) problems.push(name);
			// Every language of the closure colours the sample as with every language registered.
			for (const member of closure) {
				if (colour(prism, member) !== fullColours.get(member)) {
					problems.push(`${name}: ${member} colours differently`);
				}
			}
		}
		// Unions, as a page with several languages registers them.
		let seed = 1;
		const random = () =>
			((seed = (Math.imul(seed, 48271) + 11) % 2147483647) & 0x7fffffff) / 2147483647;
		for (let round = 0; round < 200; round++) {
			const picked = Array.from(
				{ length: 2 + (round % 3) },
				() => order[Math.floor(random() * order.length)]
			);
			registerAll(new Set(picked.flatMap(closureOf)));
			const hashes = grammars(prism, picked);
			for (const name of picked) {
				if (hashes.get(name) !== full.get(name)) problems.push(`${picked.join('+')}: ${name}`);
			}
		}
		emptyRegistry(prism, base);
		for (const name of order) {
			const syntax = syntaxes.get(name);
			if (syntax) prism.register(syntax);
		}
		return problems;
	};

	return { order, aliases, closures, hooks, check };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const { check, ...table } = await refractorLanguages();
	const output = process.argv.includes('--verify')
		? { hooks: table.hooks, problems: check() }
		: table;
	process.stdout.write(JSON.stringify(output));
}
