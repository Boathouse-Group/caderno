import { analyzeNote, type Heading } from './extract.ts';

/** Separates the headings of a section path, e.g. `2026-11-29 > Detail`. */
export const SECTION_PATH_SEPARATOR = ' > ';

/** Above this, a "several sections match" error lists no more matches. */
const MAX_LISTED_MATCHES = 20;

export interface OutlineEntry extends Pick<Heading, 'depth' | 'text' | 'line'> {
	/** The `section` value that chooses this heading alone, or null when no value can. */
	section: string | null;
}

export class SectionError extends Error {}

/** What a part of a `section` value is compared by: no leading `#`, trimmed, in lower case. */
function wantedKey(part: string): string {
	return part
		.replace(/^#+\s*/, '')
		.trim()
		.toLowerCase();
}

/** A heading's text as one part of a `section` value, so `wantedKey` gives back its text. */
function asPart(text: string): string {
	return text.startsWith('#') ? `# ${text}` : text;
}

/** True when every key of `wanted` appears in `keys`, in the same order. */
function isSubsequence(wanted: string[], keys: string[]): boolean {
	let i = 0;
	for (const key of keys) if (i < wanted.length && key === wanted[i]) i++;
	return i === wanted.length;
}

/**
 * The headings of a note with what a `section` value is resolved against. A heading's
 * ancestors are the headings whose sections contain it, from the outermost one.
 */
class SectionIndex {
	readonly headings: Heading[];
	readonly keys: string[];
	readonly ancestors: number[][];
	/** Index after the last heading inside each heading's section. */
	private readonly end: number[];
	private readonly byKey = new Map<string, number[]>();
	/** By key, how many headings the sections of the headings with that key contain. */
	private readonly spread = new Map<string, number>();
	private readonly matches = new Map<string, number[]>();
	private readonly values = new Map<number, string | null>();

	constructor(headings: Heading[]) {
		this.headings = headings;
		this.keys = headings.map((h) => h.text.toLowerCase());
		this.ancestors = [];
		this.end = headings.map(() => headings.length);
		const open: number[] = [];
		headings.forEach((h, i) => {
			while (open.length && headings[open[open.length - 1]].depth >= h.depth) {
				this.end[open.pop() as number] = i;
			}
			this.ancestors.push([...open]);
			open.push(i);
			const same = this.byKey.get(this.keys[i]);
			if (same) same.push(i);
			else this.byKey.set(this.keys[i], [i]);
		});
		headings.forEach((_, i) => {
			const key = this.keys[i];
			this.spread.set(key, (this.spread.get(key) ?? 0) + this.end[i] - i - 1);
		});
	}

	/**
	 * The headings a `section` value chooses. The whole value as one heading's text comes
	 * first; otherwise it is a path, and each part must be inside the section of the part
	 * before it, at any depth.
	 */
	match(value: string): number[] {
		let found = this.matches.get(value);
		if (!found) {
			found = this.byKey.get(wantedKey(value)) ?? this.matchPath(value);
			this.matches.set(value, found);
		}
		return found;
	}

	private matchPath(value: string): number[] {
		if (!value.includes(SECTION_PATH_SEPARATOR)) return [];
		const parts = value.split(SECTION_PATH_SEPARATOR).map(wantedKey);
		if (parts.some((p) => !p)) return [];
		const last = parts[parts.length - 1];
		const parents = parts.slice(0, -1);
		// Start from the smaller set: the headings with the last text, or the headings inside
		// the sections of one parent text.
		let candidates = this.byKey.get(last) ?? [];
		let narrowest: string | null = null;
		let cost = candidates.length;
		for (const p of parents) {
			const spread = this.spread.get(p) ?? 0;
			if (spread < cost) [narrowest, cost] = [p, spread];
		}
		if (narrowest !== null) {
			const inside = new Set<number>();
			for (const a of this.byKey.get(narrowest) ?? []) {
				for (let k = a + 1; k < this.end[a]; k++) if (this.keys[k] === last) inside.add(k);
			}
			candidates = [...inside].sort((x, y) => x - y);
		}
		return candidates.filter((i) =>
			isSubsequence(
				parents,
				this.ancestors[i].map((a) => this.keys[a])
			)
		);
	}

	/**
	 * The shortest `section` value that chooses heading `i` alone: its text when that is
	 * unique, otherwise a path through the fewest ancestors, the nearest ones first.
	 */
	valueOf(i: number): string | null {
		if (!this.values.has(i)) this.values.set(i, this.findValue(i));
		return this.values.get(i) ?? null;
	}

	private findValue(i: number): string | null {
		const text = this.headings[i].text;
		if (!text) return null;
		const chooses = (value: string) => {
			const found = this.match(value);
			return found.length === 1 && found[0] === i;
		};
		if (chooses(asPart(text))) return asPart(text);
		if (text.includes(SECTION_PATH_SEPARATOR)) return null;
		const usable = this.ancestors[i].filter((a) => {
			const t = this.headings[a].text;
			return t && !t.includes(SECTION_PATH_SEPARATOR);
		});
		for (const chosen of subsetsNearestFirst(usable)) {
			const value = [...chosen, i]
				.map((a) => asPart(this.headings[a].text))
				.join(SECTION_PATH_SEPARATOR);
			if (chooses(value)) return value;
		}
		return null;
	}
}

/**
 * The non-empty subsets of `items` (outermost first), the smallest first and, at one size,
 * the ones nearest the end first. Each subset keeps the order of `items`.
 */
function subsetsNearestFirst(items: number[]): number[][] {
	const n = items.length;
	const subsets: number[][] = [];
	for (let mask = 1; mask < 1 << n; mask++) {
		subsets.push(items.filter((_, b) => mask & (1 << b)));
	}
	const rank = (s: number[]) => s.map((a) => items.indexOf(a)).reverse();
	return subsets.sort((x, y) => {
		if (x.length !== y.length) return x.length - y.length;
		const [rx, ry] = [rank(x), rank(y)];
		for (let k = 0; k < rx.length; k++) if (rx[k] !== ry[k]) return ry[k] - rx[k];
		return 0;
	});
}

/** The headings of a note, each with the `section` value that chooses it. */
export function sectionOutline(content: string): OutlineEntry[] {
	return outlineOf(analyzeNote(content).headings);
}

/** `sectionOutline` from the headings `analyzeNote` found. */
export function outlineOf(headings: Heading[]): OutlineEntry[] {
	const index = new SectionIndex(headings);
	return index.headings.map(({ depth, text, line }, i) => ({
		depth,
		text,
		line,
		section: index.valueOf(i)
	}));
}

/**
 * Finds the section a `section` value chooses: one heading's text (case-insensitive), or a
 * heading path such as `2026-11-29 > Detail`. Throws when it chooses no section or several.
 */
export function findSection(content: string, value: string): Heading {
	return sectionIn(analyzeNote(content).headings, value);
}

/** `findSection` among the headings `analyzeNote` found. */
export function sectionIn(headings: Heading[], value: string): Heading {
	const index = new SectionIndex(headings);
	const found = index.match(value);
	if (found.length === 1) return index.headings[found[0]];
	if (found.length === 0) {
		throw new SectionError(
			value.includes(SECTION_PATH_SEPARATOR)
				? `No section matches ${JSON.stringify(value)}. In a heading path, each heading must be inside the section of the heading before it. Call read_note with outline=true to see the section value of every heading.`
				: `No section titled ${JSON.stringify(value)}. Call read_note with outline=true to see the headings.`
		);
	}
	throw new SectionError(severalMatch(index, value, found));
}

function severalMatch(index: SectionIndex, value: string, found: number[]): string {
	const lines = found.slice(0, MAX_LISTED_MATCHES).map((i) => {
		const line = index.headings[i].line;
		const choice = index.valueOf(i);
		if (choice !== null) return `- ${JSON.stringify(choice)} (line ${line})`;
		const parent = index.ancestors[i]
			.map((a) => index.valueOf(a))
			.filter((v) => v !== null)
			.pop();
		const where = parent ? `section ${JSON.stringify(parent)} or no section` : 'no section';
		return `- line ${line}: no section value chooses only this heading, because each heading path to it also leads to another heading. To change its text, use operation "replace" with old_text, and ${where}.`;
	});
	if (found.length > MAX_LISTED_MATCHES) {
		lines.push(
			`- … ${found.length - MAX_LISTED_MATCHES} more: call read_note with outline=true to see every section value.`
		);
	}
	return [
		`Several sections match ${JSON.stringify(value)}. Pass one of these values as section:`,
		...lines
	].join('\n');
}
