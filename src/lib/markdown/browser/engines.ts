/**
 * The renderer's engines in the browser's render worker (decision 0149): KaTeX and Prism load
 * when a note needs them, each in chunks of its own. Before they load, the engines draw nothing
 * and note what the render asked for, so a render that lacked a part runs again with it.
 */
import type rehypeKatex from 'rehype-katex';
import type { RenderEngines } from '../render-core.ts';

type PrismModule = typeof import('./prism.ts');

let katex: typeof rehypeKatex | undefined;
let prismModule: PrismModule | undefined;

/** What renders asked for before the part loaded. */
const asked = { languages: new Set<string>(), math: false };

export const browserEngines: RenderEngines = {
	katex: (options) => {
		if (katex) return katex(options);
		return () => {
			asked.math = true;
			return undefined;
		};
	},
	prism: {
		registered(language) {
			if (prismModule) return prismModule.prism.registered(language);
			asked.languages.add(language);
			return false;
		},
		highlight(value, language) {
			if (!prismModule) throw new Error('Prism is not loaded');
			return prismModule.prism.highlight(value, language);
		}
	}
};

/** The parts a render needs: the languages its code blocks name, and whether it has math. */
export interface EngineNeeds {
	languages: Iterable<string>;
	math: boolean;
}

/** Whether `needs` asks for a part that is not loaded. */
export function lacks(needs: EngineNeeds): boolean {
	if (needs.math && !katex) return true;
	const languages = [...needs.languages];
	if (languages.length === 0) return false;
	return prismModule ? prismModule.lacks(languages) : true;
}

/** Loads what `needs` asks for; true when an engine changed. */
export async function load(needs: EngineNeeds): Promise<boolean> {
	let changed = false;
	const languages = [...needs.languages];
	await Promise.all([
		needs.math && !katex
			? import('./math.ts').then((module) => {
					katex = module.rehypeKatex;
					changed = true;
				})
			: undefined,
		languages.length > 0
			? import('./prism.ts').then(async (module) => {
					prismModule = module;
					if (await module.ensureLanguages(languages)) changed = true;
				})
			: undefined
	]);
	return changed;
}

/** What the renders since the last call asked for and lacked, or null. */
export function takeMisses(): EngineNeeds | null {
	const languages = [...asked.languages, ...(prismModule?.takeMisses() ?? [])];
	const math = asked.math;
	asked.languages.clear();
	asked.math = false;
	return languages.length > 0 || math ? { languages, math } : null;
}
