import { EditorState, type StateCommand } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { formatKeys } from './format-keys.ts';

/** Presses a key in a text whose selection stands between `«` and `»`, or at `|`. */
function press(key: string, marked: string): string {
	const from = marked.search(/[«|]/);
	const to = marked.includes('»') ? marked.indexOf('»') - 1 : from;
	let state = EditorState.create({
		doc: marked.replace(/[«»|]/g, ''),
		selection: { anchor: from, head: to }
	});
	const command = formatKeys.find((binding) => binding.key === key)?.run as unknown as StateCommand;
	command({ state, dispatch: (tr) => (state = tr.state) });
	const { from: start, to: end } = state.selection.main;
	const text = state.doc.toString();
	return start === end
		? `${text.slice(0, start)}|${text.slice(start)}`
		: `${text.slice(0, start)}«${text.slice(start, end)}»${text.slice(end)}`;
}

describe('the keys that write marks', () => {
	it.each([
		['Mod-b', 'um «dois» três', 'um **«dois»** três'],
		['Mod-b', 'um **«dois»** três', 'um «dois» três'],
		['Mod-b', 'um do|is três', 'um **do|is** três'],
		['Mod-b', '|', '**|**'],
		['Mod-i', 'um «dois» três', 'um *«dois»* três'],
		['Mod-i', 'um *«dois»* três', 'um «dois» três'],
		['Mod-i', 'um **«dois»** três', 'um ***«dois»*** três'],
		['Mod-i', 'um ***«dois»*** três', 'um **«dois»** três'],
		['Mod-k', 'ver «o site» já', 'ver [o site](|) já'],
		['Mod-k', 'ver | já', 'ver [|]() já']
	])('%s on %j', (key, before, after) => {
		expect(press(key, before)).toBe(after);
	});
});
