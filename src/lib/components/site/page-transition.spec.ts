import { describe, expect, it } from 'vitest';
import { pageTransition, type TransitionEnd } from './page-transition';

function at(id: string | null, path: string): TransitionEnd {
	return { route: { id }, url: new URL(path, 'https://app.test') };
}

const home = at('/', '/');
const notes = at('/(notebook)/notes', '/notes');
const note = (path: string) => at('/(notebook)/notes/[...path]', `/notes/${path}`);
const folder = at('/(notebook)/folder/[...path]', '/folder/Work');
const connections = at('/settings/connections', '/settings/connections');
const sharing = at('/settings/sharing', '/settings/sharing');

describe('page transitions', () => {
	it('moves the whole content between the main sections', () => {
		expect(pageTransition(notes, connections)).toBe('section');
		expect(pageTransition(connections, note('Plan.md'))).toBe('section');
		expect(pageTransition(home, notes)).toBe('section');
		expect(pageTransition(sharing, home)).toBe('section');
	});

	it('moves only the inner area inside a section', () => {
		expect(pageTransition(note('Plan.md'), note('Work/Idea.md'))).toBe('inner');
		expect(pageTransition(notes, note('Plan.md'))).toBe('inner');
		expect(pageTransition(folder, at('/(notebook)/trash', '/trash'))).toBe('inner');
		expect(pageTransition(connections, sharing)).toBe('inner');
	});

	it('swaps at once on the first load and when only the query or the hash changes', () => {
		expect(pageTransition(null, notes)).toBeNull();
		expect(pageTransition(notes, null)).toBeNull();
		expect(
			pageTransition(
				at('/(notebook)/search', '/search?q=a'),
				at('/(notebook)/search', '/search?q=b')
			)
		).toBeNull();
		expect(
			pageTransition(
				connections,
				at('/settings/connections', '/settings/connections?assistant=claude')
			)
		).toBeNull();
		expect(pageTransition(notes, at('/(notebook)/notes', '/notes#main'))).toBeNull();
	});

	it('swaps at once to and from any other page', () => {
		expect(
			pageTransition(note('Plan.md'), at('/history/[...path]', '/history/Plan.md'))
		).toBeNull();
		expect(pageTransition(at('/precos', '/precos'), home)).toBeNull();
		expect(pageTransition(home, at('/login', '/login'))).toBeNull();
		expect(pageTransition(at(null, '/missing'), notes)).toBeNull();
	});
});
