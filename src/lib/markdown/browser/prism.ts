/**
 * Prism in the browser's render worker (decision 0149). A code block's language loads with its
 * closure (`scripts/refractor-languages.ts`), and the registry is rebuilt from empty in the order
 * of `refractor/all` whenever a language joins it, so each language colours code as it does on
 * the server, where every language is registered.
 */
import type { Root } from 'hast';
import { refractor, type Syntax } from 'refractor/core';
import { ALIASES, CLOSURES, LOADERS, ORDER } from 'virtual:refractor-languages';
import { onlyRegisteredLanguages } from '../render-core.ts';

type Hook = (env: unknown) => void;
const hooks = (refractor as unknown as { hooks: { all: Record<string, Hook[]> } }).hooks;

const INDEX = new Map(ORDER.map((name, i) => [name, i]));
onlyRegisteredLanguages(refractor);
const BASE = new Set(Object.keys(refractor.languages));
const languages = refractor.languages;

/** The language a code block's name stands for, if refractor knows it. */
function languageOf(name: string): string | undefined {
	return Object.hasOwn(ALIASES, name) ? ALIASES[name] : INDEX.has(name) ? name : undefined;
}

const syntaxes = new Map<string, Syntax>();
let registered = new Set<string>();

/** Languages a render asked for that the registry lacks: it then runs again with them. */
const misses = new Set<string>();
let highlighting = false;

// A hook can look a language up while it colours (the code blocks inside Markdown).
refractor.languages = new Proxy(languages, {
	get(target, key, receiver) {
		if (highlighting && typeof key === 'string' && !Object.hasOwn(target, key) && languageOf(key)) {
			misses.add(key);
		}
		return Reflect.get(target, key, receiver) as unknown;
	}
});

/** Whether a language of `names` is known and not registered yet. */
export function lacks(names: Iterable<string>): boolean {
	for (const name of names) {
		const language = languageOf(name);
		if (language && !registered.has(language)) return true;
	}
	return false;
}

/** Loads the closures of `names` and registers them; true when the registry changed. */
export async function ensureLanguages(names: Iterable<string>): Promise<boolean> {
	const wanted = new Set(registered);
	for (const name of names) {
		const language = languageOf(name);
		if (!language) continue;
		for (const i of CLOSURES[language] ?? [INDEX.get(language) ?? -1]) wanted.add(ORDER[i]);
	}
	if (wanted.size === registered.size) return false;
	await Promise.all(
		[...wanted]
			.filter((name) => !syntaxes.has(name))
			.map(async (name) => syntaxes.set(name, (await LOADERS[name]()).default))
	);
	for (const key of Object.keys(languages)) {
		if (!BASE.has(key)) delete languages[key];
	}
	hooks.all = {};
	for (const name of ORDER) {
		const syntax = syntaxes.get(name);
		if (wanted.has(name) && syntax) refractor.register(syntax);
	}
	registered = wanted;
	return true;
}

/** The renderer's Prism engine. A language it lacks is a miss. */
export const prism = {
	registered(language: string): boolean {
		if (refractor.registered(language)) return true;
		if (languageOf(language)) misses.add(language);
		return false;
	},
	highlight(value: string, language: string): Root {
		highlighting = true;
		try {
			return refractor.highlight(value, language);
		} finally {
			highlighting = false;
		}
	}
};

/** The misses since the last call. */
export function takeMisses(): string[] {
	const list = [...misses];
	misses.clear();
	return list;
}
