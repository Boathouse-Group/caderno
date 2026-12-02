import { describe, expect, it } from 'vitest';
import { FailedRenders, RenderedHtml, renderKey } from './rendered-html.ts';

const WORDS = { title: 'A', words: {} } as never;

function input(content: string, links: [string, { path: string; href: string } | null][] = []) {
	return {
		content,
		context: { path: 'A.md', notes: new Map([['A.md', { content, links: new Map(links) }]]) },
		words: WORDS
	};
}

describe('renderKey', () => {
	it('is the same for the same input, and differs when a text or a link answer differs', () => {
		const base = renderKey(input('Text [[B]]', [['B', { path: 'B.md', href: '/notes/B.md' }]]));
		expect(renderKey(input('Text [[B]]', [['B', { path: 'B.md', href: '/notes/B.md' }]]))).toBe(
			base
		);
		expect(renderKey(input('Text [[B]]', [['B', null]]))).not.toBe(base);
		expect(
			renderKey(input('Other [[B]]', [['B', { path: 'B.md', href: '/notes/B.md' }]]))
		).not.toBe(base);
		// A render that also gives the title is another render.
		const text = input('Text [[B]]', [['B', { path: 'B.md', href: '/notes/B.md' }]]);
		expect(renderKey({ ...text, titleOf: 'A.md' })).not.toBe(base);
	});
});

describe('RenderedHtml', () => {
	it('keeps the newest renders and lets the oldest go', () => {
		const kept = new RenderedHtml<string>(2);
		kept.set('a', '<p>a</p>');
		kept.set('b', '<p>b</p>');
		// Reading a render makes it the newest.
		expect(kept.get('a')).toBe('<p>a</p>');
		kept.set('c', '<p>c</p>');
		expect(kept.get('b')).toBeNull();
		expect(kept.get('a')).toBe('<p>a</p>');
		expect(kept.get('c')).toBe('<p>c</p>');
	});
});

describe('FailedRenders', () => {
	it('remembers the inputs that failed, as many as it is sized for', () => {
		const failed = new FailedRenders(2);
		failed.add('a');
		failed.add('b');
		expect(failed.has('a')).toBe(true);
		failed.add('c');
		expect(failed.has('a')).toBe(false);
		expect(failed.has('b')).toBe(true);
		expect(failed.has('c')).toBe(true);
	});

	it('keeps the title the render read before it failed, when there is one', () => {
		const failed = new FailedRenders(2);
		failed.add('a', 'Plan');
		failed.add('b');
		expect(failed.titleOf('a')).toBe('Plan');
		expect(failed.titleOf('b')).toBeUndefined();
		// Failing again without a title keeps none.
		failed.add('a');
		expect(failed.titleOf('a')).toBeUndefined();
	});
});
