import { EditorSelection, type StateCommand } from '@codemirror/state';
import type { KeyBinding } from '@codemirror/view';

/** Puts `mark` around each selection, or around the word at the cursor, or takes it off. */
const around =
	(mark: string): StateCommand =>
	({ state, dispatch }) => {
		const size = mark.length;
		const at = (from: number, to: number) => state.doc.sliceString(Math.max(0, from), to);
		const single = mark[0].repeat(size + 1);
		const change = state.changeByRange((range) => {
			const word = range.empty ? state.wordAt(range.head) : null;
			const { from, to } = word ?? range;
			const outside =
				at(from - size, from) === mark &&
				at(to, to + size) === mark &&
				// `**` is not two of `*`, but `***` holds both.
				(size > 1 || at(from - 2, from) !== mark.repeat(2) || at(from - 3, from) === single + mark);
			if (outside) {
				return {
					changes: [
						{ from: from - size, to: from },
						{ from: to, to: to + size }
					],
					range: EditorSelection.range(range.anchor - size, range.head - size)
				};
			}
			return {
				changes: [
					{ from, insert: mark },
					{ from: to, insert: mark }
				],
				range: EditorSelection.range(range.anchor + size, range.head + size)
			};
		});
		dispatch(state.update(change, { scrollIntoView: true, userEvent: 'input' }));
		return true;
	};

/** `[words]()` around the selection, with the cursor where the address goes. */
const link: StateCommand = ({ state, dispatch }) => {
	const change = state.changeByRange(({ from, to }) => ({
		changes: [
			{ from, insert: '[' },
			{ from: to, insert: ']()' }
		],
		range: EditorSelection.cursor(from === to ? from + 1 : to + 3)
	}));
	dispatch(state.update(change, { scrollIntoView: true, userEvent: 'input' }));
	return true;
};

export const formatKeys: KeyBinding[] = [
	{ key: 'Mod-b', run: around('**') },
	{ key: 'Mod-i', run: around('*') },
	{ key: 'Mod-k', run: link }
];
