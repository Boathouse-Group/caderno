import { expect, it } from 'vitest';
import { NoteError } from './scope';

const FIXED = 'A fixed text';
const path = ['a.md'].join('');

/** Never called: `pnpm check` fails when one of the marked lines compiles. */
export function textsWithValues(yes: boolean) {
	const written = `Not found: ${path}`;
	const helper = (p: string) => `Not found: ${p}`;
	return [
		// @ts-expect-error -- a template with a value
		new NoteError('not_found', `Not found: ${path}`),
		// @ts-expect-error -- the same one, in a variable
		new NoteError('not_found', written),
		// @ts-expect-error -- and from a helper
		new NoteError('not_found', helper(path)),
		// @ts-expect-error -- a concatenation
		new NoteError('not_found', 'Not found: ' + path),
		// @ts-expect-error -- the same one, by its method
		new NoteError('not_found', 'Not found: '.concat(path)),
		// @ts-expect-error -- one side of a ternary has a value
		new NoteError('not_found', yes ? FIXED : `Not found: ${path}`),
		// @ts-expect-error -- a template of a number
		new NoteError('not_found', `Over ${path.length} notes`),
		// @ts-expect-error -- any string
		new NoteError('not_found', path)
	];
}

it('takes a fixed text, or a function that names the paths', () => {
	const fixed = [
		new NoteError('not_found', 'A fixed text'),
		new NoteError('not_found', FIXED),
		new NoteError('not_found', path ? FIXED : 'Another one', 'hidden')
	];
	for (const err of fixed) {
		err.namePaths(() => 'b.md');
		expect(err.message).toBe(FIXED);
	}
	const named = new NoteError('not_found', (name) => `Not found: ${name(path)}, ${path}`);
	expect(named.message).toBe('Not found: a.md, a.md');
	named.namePaths((p) => `@Obra/${p}`);
	expect(named.message).toBe('Not found: @Obra/a.md, a.md');
	expect(named).toBeInstanceOf(NoteError);
});
