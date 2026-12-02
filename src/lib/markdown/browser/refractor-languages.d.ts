/** Made at build time by `refractorLanguagesModule` (scripts/browser-renderer.ts). */
declare module 'virtual:refractor-languages' {
	import type { Syntax } from 'refractor/core';

	/** Every language, in the order `refractor/all` registers them. */
	export const ORDER: string[];
	/** Each alias, and the language it names. */
	export const ALIASES: Record<string, string>;
	/** The languages to register with a language, as indexes into `ORDER`, when more than itself. */
	export const CLOSURES: Record<string, number[]>;
	/** Each language's module, loaded on demand. */
	export const LOADERS: Record<string, () => Promise<{ default: Syntax }>>;
}
