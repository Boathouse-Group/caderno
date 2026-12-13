import { createRawSnippet } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '@fontsource-variable/dm-sans';
import '../layout.css';
import { afterNavigate, invalidate } from '$app/navigation';
import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
import { m } from '#lib/paraglide/messages.js';
import Layout from './+layout.svelte';
import type { LayoutData, LayoutProps } from './$types';

/* The sort button in the sidebar: where it sits, and what a choice does to the list. */

vi.mock('$app/navigation', () => ({
	afterNavigate: vi.fn(),
	beforeNavigate: vi.fn(),
	goto: vi.fn(),
	invalidate: vi.fn(),
	invalidateAll: vi.fn(),
	onNavigate: vi.fn()
}));
vi.mock('$app/state', () => ({
	page: {
		data: {},
		form: null,
		params: {},
		route: { id: '/(notebook)/notes' },
		state: {},
		status: 200,
		url: new URL('http://localhost/notes')
	},
	navigating: { to: null }
}));
vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: 'App' }));
vi.mock('#lib/markdown/browser/preload.ts', () => ({ preloadRendererWhenIdle: () => {} }));

const byName = {
	folders: [],
	order: 'name',
	notes: [{ path: 'Ata.md' }, { path: 'Zelo.md' }],
	builtInSkills: [],
	targets: [],
	sidebar: null,
	sidebarWidth: null,
	stamp: 's'
} as unknown as LayoutData;
const byChange = {
	...byName,
	order: 'changed',
	notes: [
		{ path: 'Ata.md', changed: 1 },
		{ path: 'Zelo.md', changed: 2 }
	]
} as unknown as LayoutData;

const props = (data: LayoutData): LayoutProps => ({
	data,
	children: createRawSnippet(() => ({ render: () => '<h1>Nota</h1>' })),
	params: {}
});

const button = () => page.getByRole('button', { name: m.notes_sort() });
const choice = (name: string) => page.getByRole('menuitemradio', { name });
const listed = () =>
	[...document.querySelectorAll('[data-testid="note-link"]')].map((a) => a.textContent?.trim());

/** Answers the post of a choice; everything else the page asks gets nothing. */
function answer(with_: () => Response | Promise<Response>) {
	const posts: { url: string; order: unknown }[] = [];
	vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		if (init?.method !== 'POST') return new Response(null, { status: 401 });
		posts.push({ url, order: (init.body as URLSearchParams | FormData).get('order') });
		return with_();
	});
	return posts;
}

/**
 * An action's answer. None carries `data`, and no request is rejected: SvelteKit reads both with
 * its running client, which a component test does not start. It hands a lost connection to the
 * menu as the same `error` result.
 */
const result = (body: object) => new Response(JSON.stringify(body));
const saved = () => result({ type: 'success', status: 200 });

beforeEach(async () => {
	localStorage.clear();
	vi.mocked(invalidate).mockReset().mockResolvedValue(undefined);
	await page.viewport(1280, 900);
});

describe('a choice of order', () => {
	it('is posted, and the list and the check mark change together when it is saved', async () => {
		const screen = await render(Layout, props(byName));
		const posts = answer(saved);
		vi.mocked(invalidate).mockImplementation(() => screen.rerender(props(byChange)));
		expect(listed()).toEqual(['Ata', 'Zelo']);

		await button().click();
		await expect.element(choice(m.notes_sort_name())).toHaveAttribute('aria-checked', 'true');
		await choice(m.notes_sort_changed()).click();

		await expect.poll(listed).toEqual(['Zelo', 'Ata']);
		expect(posts).toHaveLength(1);
		expect(posts[0].order).toBe('changed');
		expect(new URL(posts[0].url, location.href).pathname).toBe('/notes');
		expect(new URL(posts[0].url, location.href).search).toBe('?/order');
		expect(vi.mocked(invalidate).mock.calls).toEqual([[NOTEBOOK_DEPENDENCY]]);
		await button().click();
		await expect.element(choice(m.notes_sort_changed())).toHaveAttribute('aria-checked', 'true');
		expect(document.querySelector('[role="alert"]')).toBeNull();
	});

	it.each([
		['the server fails', () => result({ type: 'error', status: 500, error: { message: 'x' } })],
		['the server refuses it', () => result({ type: 'failure', status: 400 })]
	])('leaves the list and the check mark as they were when %s, and says so', async (_, fails) => {
		await render(Layout, props(byName));
		answer(fails);
		await button().click();
		await choice(m.notes_sort_changed()).click();

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.notes_action_error());
		expect(listed()).toEqual(['Ata', 'Zelo']);
		expect(invalidate).not.toHaveBeenCalled();
		await button().click();
		await expect.element(choice(m.notes_sort_name())).toHaveAttribute('aria-checked', 'true');

		// Trying again works, and takes the message away.
		answer(saved);
		await choice(m.notes_sort_changed()).click();
		await expect.poll(() => vi.mocked(invalidate).mock.calls.length).toBe(1);
		expect(document.querySelector('[role="alert"]')).toBeNull();
	});
});

describe('the message of a save that failed', () => {
	const alert = () => document.querySelector('[role="alert"]');

	async function fail() {
		const screen = await render(Layout, props(byName));
		answer(() => result({ type: 'error', status: 500, error: { message: 'x' } }));
		await button().click();
		await choice(m.notes_sort_changed()).click();
		await expect.element(page.getByRole('alert')).toBeVisible();
		return screen;
	}

	it('goes away when the person goes to another page', async () => {
		await fail();
		const [leave] = vi.mocked(afterNavigate).mock.calls.at(-1)!;
		leave({} as Parameters<typeof leave>[0]);
		await expect.poll(alert).toBeNull();
	});

	it('goes away when the order of the list changes', async () => {
		const screen = await fail();
		await screen.rerender(props(byChange));
		await expect.poll(alert).toBeNull();
	});

	it('goes away at a choice of the order already in use, which is saved again', async () => {
		await fail();
		const posts = answer(saved);
		await button().click();
		await choice(m.notes_sort_name()).click();
		await expect.poll(alert).toBeNull();
		await expect.poll(() => posts.length).toBe(1);
		expect(posts[0].order).toBe('name');
		await expect.poll(() => vi.mocked(invalidate).mock.calls.length).toBe(1);
	});

	it('goes away at a choice of the order already in use made with the keyboard', async () => {
		await fail();
		const posts = answer(saved);
		(button().element() as HTMLElement).focus();
		await userEvent.keyboard('{Enter}');
		await expect.element(choice(m.notes_sort_name())).toBeVisible();
		await userEvent.keyboard('{Home}');
		await expect.element(choice(m.notes_sort_name())).toHaveFocus();
		await userEvent.keyboard('{Enter}');
		await expect.poll(alert).toBeNull();
		await expect.poll(() => posts.length).toBe(1);
		expect(posts[0].order).toBe('name');
	});
});

describe('a choice made while a save runs', () => {
	const failure = () => result({ type: 'error', status: 500, error: { message: 'x' } });

	/** Every post waits until the test answers it, in the order they were made. */
	function hold() {
		const waiting: ((response: Response) => void)[] = [];
		const posts = answer(() => new Promise<Response>((resolve) => waiting.push(resolve)));
		return { posts, answerNext: (response: Response) => waiting.shift()!(response) };
	}

	/** The list on screen follows the last order posted, once a save ends well. */
	function follow(screen: Awaited<ReturnType<typeof render>>, posts: { order: unknown }[]) {
		vi.mocked(invalidate).mockImplementation(() =>
			screen.rerender(props(posts.at(-1)!.order === 'changed' ? byChange : byName))
		);
	}

	it('is saved after the first one, and the last choice wins', async () => {
		const screen = await render(Layout, props(byName));
		const { posts, answerNext } = hold();
		follow(screen, posts);

		await button().click();
		await choice(m.notes_sort_changed()).click();
		await expect.poll(() => posts.length).toBe(1);
		await button().click();
		await expect.element(choice(m.notes_sort_name())).toHaveAttribute('aria-checked', 'true');
		await choice(m.notes_sort_name()).click();
		expect(posts).toHaveLength(1);

		answerNext(saved());
		await expect.poll(() => posts.length).toBe(2);
		expect(posts.map((post) => post.order)).toEqual(['changed', 'name']);
		answerNext(saved());
		await expect.poll(listed).toEqual(['Ata', 'Zelo']);
		await button().click();
		await expect.element(choice(m.notes_sort_name())).toHaveAttribute('aria-checked', 'true');
		expect(document.querySelector('[role="alert"]')).toBeNull();
	});

	it('is saved when the first one fails, and the check mark stays with the list', async () => {
		const screen = await render(Layout, props(byName));
		const { posts, answerNext } = hold();
		follow(screen, posts);

		await button().click();
		await choice(m.notes_sort_changed()).click();
		await expect.poll(() => posts.length).toBe(1);
		await button().click();
		await expect.element(choice(m.notes_sort_name())).toHaveAttribute('aria-checked', 'true');
		await choice(m.notes_sort_changed()).click();
		expect(posts).toHaveLength(1);

		answerNext(failure());
		await expect.poll(() => posts.length).toBe(2);
		expect(listed()).toEqual(['Ata', 'Zelo']);
		answerNext(saved());
		await expect.poll(listed).toEqual(['Zelo', 'Ata']);
		expect(posts.map((post) => post.order)).toEqual(['changed', 'changed']);
		expect(document.querySelector('[role="alert"]')).toBeNull();
	});

	it('is saved when it is the order on screen and the first one fails', async () => {
		const screen = await render(Layout, props(byName));
		const { posts, answerNext } = hold();
		follow(screen, posts);

		await button().click();
		await choice(m.notes_sort_changed()).click();
		await expect.poll(() => posts.length).toBe(1);
		await button().click();
		await choice(m.notes_sort_name()).click();

		answerNext(failure());
		await expect.poll(() => posts.length).toBe(2);
		expect(posts.map((post) => post.order)).toEqual(['changed', 'name']);
		expect(listed()).toEqual(['Ata', 'Zelo']);
		answerNext(saved());
		await expect.poll(() => vi.mocked(invalidate).mock.calls.length).toBe(1);
		expect(document.querySelector('[role="alert"]')).toBeNull();
	});

	it('is saved when the first one succeeds and the list on screen does not change', async () => {
		await render(Layout, props(byName));
		const { posts, answerNext } = hold();

		await button().click();
		await choice(m.notes_sort_changed()).click();
		await expect.poll(() => posts.length).toBe(1);
		await button().click();
		await choice(m.notes_sort_name()).click();

		// `invalidate` applies no new data, so the list is still by name.
		answerNext(saved());
		await expect.poll(() => posts.length).toBe(2);
		expect(posts.map((post) => post.order)).toEqual(['changed', 'name']);
		answerNext(saved());
		await expect.poll(() => vi.mocked(invalidate).mock.calls.length).toBe(2);
		expect(posts).toHaveLength(2);
	});

	it('is not saved again when it is what the first one sent and that succeeded', async () => {
		const screen = await render(Layout, props(byName));
		const { posts, answerNext } = hold();
		follow(screen, posts);

		await button().click();
		await choice(m.notes_sort_changed()).click();
		await expect.poll(() => posts.length).toBe(1);
		await button().click();
		await choice(m.notes_sort_changed()).click();

		answerNext(saved());
		await expect.poll(listed).toEqual(['Zelo', 'Ata']);
		await new Promise((done) => setTimeout(done, 200));
		expect(posts).toHaveLength(1);
		expect(document.querySelector('[role="alert"]')).toBeNull();
	});
});

describe('the sort button', () => {
	const inside = (inner: DOMRect, outer: DOMRect) =>
		inner.left >= outer.left &&
		inner.right <= outer.right &&
		inner.top >= outer.top &&
		inner.bottom <= outer.bottom;

	it.each([256, 288, 448])(
		'sits in the first row of the card at %i px, beside Home, 36 px square',
		async (width) => {
			await render(Layout, props({ ...byName, sidebarWidth: width }));
			const box = button().element().getBoundingClientRect();
			const home = document.querySelector('[data-testid="notes-home"]')!;
			expect([box.width, box.height]).toEqual([36, 36]);
			expect(inside(box, home.getBoundingClientRect())).toBe(true);
			expect(home.querySelector('.truncate')!.getBoundingClientRect().right).toBeLessThanOrEqual(
				box.left
			);
		}
	);

	it('opens a menu that stays on the screen, of 44 px targets on a phone', async () => {
		await page.viewport(360, 740);
		await render(Layout, props(byName));
		await page.getByTestId('notes-list-toggle').click();
		const box = button().element().getBoundingClientRect();
		expect([box.width, box.height]).toEqual([44, 44]);
		await button().click();
		for (const name of [m.notes_sort_name(), m.notes_sort_changed()]) {
			await expect.element(choice(name)).toBeVisible();
			const item = choice(name).element().getBoundingClientRect();
			expect(item.height).toBeGreaterThanOrEqual(44);
			expect(inside(item, new DOMRect(0, 0, 360, 740))).toBe(true);
		}
	});

	it('opens on a press and names itself on hover', async () => {
		await render(Layout, props(byName));
		await userEvent.hover(button());
		await expect.element(page.getByRole('tooltip')).toHaveTextContent(m.notes_sort());
		await button().click();
		await expect.element(page.getByRole('menu')).toBeVisible();
		await expect.element(button()).toHaveAttribute('aria-expanded', 'true');
	});
});
