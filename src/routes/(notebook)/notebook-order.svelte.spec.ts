import { createRawSnippet } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '@fontsource-variable/dm-sans';
import '../layout.css';
import { afterNavigate, invalidate } from '$app/navigation';
import { FOLDER_POSITIONS, NOTE_ORDERS, type TreeOrder } from '#lib/notes/order.ts';
import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale, overwriteGetLocale } from '#lib/paraglide/runtime.js';
import Layout from './+layout.svelte';
import type { LayoutData, LayoutProps } from './$types';

/* The sort button beside the sidebar's search: where it sits, and what a choice does to the list. */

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

const DEFAULT: TreeOrder = { order: 'name', folderPosition: 'first' };

/** When each note changed and was created: "Casa" has the note changed last, "Ata" is the newest. */
const TIMES: Record<string, Record<string, number>> = {
	name: {},
	changed: { 'Ata.md': 1, 'Zelo.md': 2, 'Casa/Obras.md': 3 },
	created: { 'Ata.md': 3, 'Zelo.md': 1, 'Casa/Obras.md': 2 }
};

/** The same notebook in any order, with the time of that order. "Skills" has no note. */
const props = (order: Partial<TreeOrder> = {}, over: Partial<LayoutData> = {}): LayoutProps => ({
	data: {
		folders: [{ path: 'Casa', isPrivate: false, isProtected: false, shared: null }],
		...DEFAULT,
		...order,
		notes: ['Ata.md', 'Zelo.md', 'Casa/Obras.md'].map((path) => ({
			path,
			time: TIMES[order.order ?? 'name'][path]
		})),
		builtInSkills: [],
		targets: [],
		sidebar: null,
		sidebarWidth: null,
		stamp: 's',
		...over
	} as unknown as LayoutData,
	children: createRawSnippet(() => ({ render: () => '<h1>Nota</h1>' })),
	params: {}
});

const button = () => page.getByRole('button', { name: m.notes_sort() });
const choice = (name: string) => page.getByRole('menuitemradio', { name, exact: true });
const alert = () => document.querySelector('[role="alert"]');
const pause = () => new Promise((done) => setTimeout(done, 200));

/** The rows of the tree on screen, from top to bottom, with the folders closed. */
const listed = () =>
	[...document.querySelectorAll('#notes-sidebar summary, [data-testid="note-link"]')]
		.filter((row) => row.checkVisibility())
		.map((row) => row.textContent?.trim());

const BY_NAME = ['Casa', 'Skills', 'Ata', 'Zelo'];
const BY_CHANGE = ['Casa', 'Skills', 'Zelo', 'Ata'];
const FOLDERS_LAST = ['Ata', 'Zelo', 'Casa', 'Skills'];
const MIXED = ['Ata', 'Casa', 'Skills', 'Zelo'];

async function choose(name: string) {
	await button().click();
	await choice(name).click();
}

async function expectChecked(...names: string[]) {
	await button().click();
	for (const name of names)
		await expect.element(choice(name)).toHaveAttribute('aria-checked', 'true');
	expect(document.querySelectorAll('[role="menuitemradio"][aria-checked="true"]')).toHaveLength(
		names.length
	);
}

type Reply = 'saved' | 'error' | 'refused';

/**
 * The action's answers. None carries `data`, and no request is rejected: SvelteKit reads both with
 * its running client, which a component test does not start. It hands a lost connection to the
 * menu as the same `error` result.
 */
const REPLIES = {
	saved: { type: 'success', status: 200 },
	error: { type: 'error', status: 500, error: { message: 'x' } },
	refused: { type: 'failure', status: 400 }
};

/**
 * Answers the posts of the menu and keeps the account as the server does: a saved post changes
 * only the choices in it. Everything else the page asks gets nothing.
 */
function answer(reply: () => Reply | Promise<Reply>) {
	const posts: Record<string, unknown>[] = [];
	const urls: URL[] = [];
	const account: TreeOrder = { ...DEFAULT };
	vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
		const url = input instanceof Request ? input.url : String(input);
		if (init?.method !== 'POST') return new Response(null, { status: 401 });
		const sent = Object.fromEntries(init.body as URLSearchParams | FormData);
		posts.push(sent);
		urls.push(new URL(url, location.href));
		const replied = await reply();
		if (replied === 'saved') Object.assign(account, sent);
		return new Response(JSON.stringify(REPLIES[replied]));
	});
	return { posts, urls, account };
}

/** Every post waits until the test answers it, in the order they were made. */
function hold() {
	const waiting: ((reply: Reply) => void)[] = [];
	const server = answer(() => new Promise<Reply>((resolve) => waiting.push(resolve)));
	return { ...server, answerNext: (reply: Reply) => waiting.shift()!(reply) };
}

/** A reload of the sidebar's data shows what the account has. */
function follow(screen: Awaited<ReturnType<typeof render>>, account: TreeOrder) {
	vi.mocked(invalidate).mockImplementation(() => screen.rerender(props(account)));
}

beforeEach(async () => {
	localStorage.clear();
	vi.mocked(invalidate).mockReset().mockResolvedValue(undefined);
	await page.viewport(1280, 900);
});

describe('the tree on screen', () => {
	it.each([
		[{}, BY_NAME],
		[{ order: 'changed' }, BY_CHANGE],
		[{ folderPosition: 'last' }, FOLDERS_LAST],
		[{ order: 'changed', folderPosition: 'last' }, ['Zelo', 'Ata', 'Casa', 'Skills']],
		[{ folderPosition: 'mixed' }, MIXED],
		[{ order: 'changed', folderPosition: 'mixed' }, ['Casa', 'Zelo', 'Ata', 'Skills']],
		[{ order: 'created' }, ['Casa', 'Skills', 'Ata', 'Zelo']],
		[{ order: 'created', folderPosition: 'last' }, ['Ata', 'Zelo', 'Casa', 'Skills']],
		[{ order: 'created', folderPosition: 'mixed' }, ['Ata', 'Casa', 'Zelo', 'Skills']]
	] as [Partial<TreeOrder>, string[]][])('is in the order of %j', async (order, rows) => {
		await render(Layout, props(order));
		expect(listed()).toEqual(rows);
		// What is in the page is what is on screen, and the places around the tree stay.
		const tops = [
			...document.querySelectorAll('#notes-sidebar a:not([title]), #notes-sidebar summary')
		]
			.filter((row) => row.checkVisibility())
			.map((row) => ({ name: row.textContent?.trim(), top: row.getBoundingClientRect().top }));
		expect(tops.map(({ name }) => name)).toEqual([
			m.notes_home(),
			...rows,
			m.shared_open_link(),
			m.trash_open()
		]);
		expect(tops.map(({ top }) => top)).toEqual(
			tops.map(({ top }) => top).toSorted((a, b) => a - b)
		);
	});

	it('is the order of the Tab key, with the folders mixed', async () => {
		await render(Layout, props({ folderPosition: 'mixed' }));
		document.querySelector<HTMLElement>('[data-testid="notes-home"]')!.focus();
		for (const name of MIXED) {
			await userEvent.keyboard('{Tab}');
			// The link to a folder's page comes before its row.
			if (document.activeElement?.matches('[data-testid="folder-link"]'))
				await userEvent.keyboard('{Tab}');
			expect(document.activeElement?.textContent?.trim()).toBe(name);
		}
	});

	it('draws a folder and a note of the same path', async () => {
		const folder = { path: 'Ata.md', isPrivate: false, isProtected: false, shared: null };
		await render(Layout, props({ folderPosition: 'mixed' }, { folders: [folder] }));
		expect(listed()).toEqual(['Ata', 'Ata.md', 'Casa', 'Skills', 'Zelo']);
	});
});

describe('a choice in the sort menu', () => {
	it.each([
		[
			'order',
			'changed',
			() => m.notes_sort_changed(),
			() => m.notes_folder_position_first(),
			BY_CHANGE
		],
		[
			'folderPosition',
			'mixed',
			() => m.notes_folder_position_mixed(),
			() => m.notes_sort_name(),
			MIXED
		]
	])(
		'of the %s is posted alone, and the list and the check mark change together when it is saved',
		async (group, value, name, other, rows) => {
			const screen = await render(Layout, props());
			const { posts, urls, account } = answer(() => 'saved');
			follow(screen, account);
			expect(listed()).toEqual(BY_NAME);

			await expectChecked(m.notes_sort_name(), m.notes_folder_position_first());
			await choice(name()).click();

			await expect.poll(listed).toEqual(rows);
			expect(posts).toEqual([{ [group]: value }]);
			expect(urls[0].pathname).toBe('/notes');
			expect(urls[0].search).toBe('?/order');
			expect(vi.mocked(invalidate).mock.calls).toEqual([[NOTEBOOK_DEPENDENCY]]);
			await expectChecked(name(), other());
			expect(alert()).toBeNull();
		}
	);

	it('goes from an order by time to the other, with the folders where they are', async () => {
		const before: TreeOrder = { order: 'changed', folderPosition: 'mixed' };
		const screen = await render(Layout, props(before));
		const { posts, account } = answer(() => 'saved');
		Object.assign(account, before);
		follow(screen, account);
		await choose(m.notes_sort_created());
		await expect.poll(listed).toEqual(['Ata', 'Casa', 'Zelo', 'Skills']);
		expect(posts).toEqual([{ order: 'created' }]);
		await expectChecked(m.notes_sort_created(), m.notes_folder_position_mixed());
	});

	it('is posted from the button of the phone too', async () => {
		await page.viewport(390, 800);
		const screen = await render(Layout, props());
		const { posts, account } = answer(() => 'saved');
		follow(screen, account);
		await page.getByTestId('notes-list-toggle').click();
		await choose(m.notes_folder_position_last());
		await expect.poll(listed).toEqual(FOLDERS_LAST);
		expect(posts).toEqual([{ folderPosition: 'last' }]);
		await expectChecked(m.notes_sort_name(), m.notes_folder_position_last());
	});

	it.each<[string, Reply]>([
		['the server fails', 'error'],
		['the server refuses it', 'refused']
	])('leaves the list and the check mark as they were when %s, and says so', async (_, fails) => {
		await render(Layout, props());
		answer(() => fails);
		await choose(m.notes_sort_changed());

		await expect.element(page.getByRole('alert')).toHaveTextContent(m.notes_action_error());
		expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
		expect(listed()).toEqual(BY_NAME);
		expect(invalidate).not.toHaveBeenCalled();
		await expectChecked(m.notes_sort_name(), m.notes_folder_position_first());

		// Trying again works, and takes the message away.
		answer(() => 'saved');
		await choice(m.notes_sort_changed()).click();
		await expect.poll(() => vi.mocked(invalidate).mock.calls.length).toBe(1);
		expect(alert()).toBeNull();
	});
});

describe('the message of a save that failed', () => {
	async function fail() {
		const screen = await render(Layout, props());
		answer(() => 'error');
		await choose(m.notes_sort_changed());
		await expect.element(page.getByRole('alert')).toBeVisible();
		return screen;
	}

	it('goes away when the person goes to another page', async () => {
		await fail();
		const [leave] = vi.mocked(afterNavigate).mock.calls.at(-1)!;
		leave({} as Parameters<typeof leave>[0]);
		await expect.poll(alert).toBeNull();
	});

	it.each<Partial<TreeOrder>>([{ order: 'changed' }, { folderPosition: 'last' }])(
		'goes away when the list changes to %j',
		async (order) => {
			const screen = await fail();
			// New data in the same order, as a note changed elsewhere brings, keeps it.
			await screen.rerender(props({}, { stamp: 'other' }));
			await pause();
			expect(alert()).not.toBeNull();
			await screen.rerender(props(order));
			await expect.poll(alert).toBeNull();
		}
	);

	it('is in view above a long list scrolled to its end', async () => {
		await page.viewport(1280, 700);
		const notes = Array.from({ length: 80 }, (_, i) => ({ path: `Nota ${i}.md` }));
		await render(Layout, props({}, { notes }));
		answer(() => 'error');
		const list = document.querySelector('#notes-sidebar')!;
		list.scrollTop = list.scrollHeight;
		expect(list.scrollTop).toBeGreaterThan(500);
		await choose(m.notes_sort_changed());
		await expect.element(page.getByRole('alert')).toBeVisible();
		const message = box(alert()!);
		const card = box(document.querySelector('[data-testid="notes-card"]')!);
		expect(inside(message, card)).toBe(true);
		expect(inside(message, new DOMRect(0, 0, 1280, 700))).toBe(true);
		expect(message.bottom).toBeLessThanOrEqual(box(list).top);
		// Its words start where the arrows of the rows do.
		const text = document.createRange();
		text.selectNodeContents(alert()!);
		const arrow = document.querySelector('#notes-sidebar summary svg')!;
		expect(text.getBoundingClientRect().left).toBeCloseTo(box(arrow).left, 0);
	});

	const inUse = [
		['order', 'name', () => m.notes_sort_name(), '{Home}'],
		[
			'folderPosition',
			'first',
			() => m.notes_folder_position_first(),
			`{Home}${'{ArrowDown}'.repeat(NOTE_ORDERS.length)}`
		]
	] as const;

	it.each(inUse)(
		'goes away at a choice of the %s already in use, which is saved again',
		async (group, value, name) => {
			await fail();
			const { posts } = answer(() => 'saved');
			await choose(name());
			await expect.poll(alert).toBeNull();
			await expect.poll(() => posts).toEqual([{ [group]: value }]);
			await expect.poll(() => vi.mocked(invalidate).mock.calls.length).toBe(1);
			await pause();
			expect(posts).toHaveLength(1);
		}
	);

	it.each(inUse)(
		'goes away at a choice of the %s already in use made with the keyboard',
		async (group, value, name, keys) => {
			await fail();
			const { posts } = answer(() => 'saved');
			(button().element() as HTMLElement).focus();
			await userEvent.keyboard('{Enter}');
			await expect.element(choice(name())).toBeVisible();
			await userEvent.keyboard(keys);
			await expect.element(choice(name())).toHaveFocus();
			await userEvent.keyboard('{Enter}');
			await expect.poll(alert).toBeNull();
			await expect.poll(() => posts).toEqual([{ [group]: value }]);
		}
	);
});

describe('a choice made while a save runs', () => {
	/** A first choice, by last change, whose save the test answers later. */
	async function saving() {
		const screen = await render(Layout, props());
		const server = hold();
		follow(screen, server.account);
		await choose(m.notes_sort_changed());
		await expect.poll(() => server.posts.length).toBe(1);
		return server;
	}

	it('is saved after the first one, and the last choice wins', async () => {
		const { posts, answerNext } = await saving();
		await expectChecked(m.notes_sort_name(), m.notes_folder_position_first());
		await choice(m.notes_sort_name()).click();
		expect(posts).toHaveLength(1);

		answerNext('saved');
		await expect.poll(() => posts).toEqual([{ order: 'changed' }, { order: 'name' }]);
		answerNext('saved');
		await expect.poll(listed).toEqual(BY_NAME);
		await expectChecked(m.notes_sort_name(), m.notes_folder_position_first());
		expect(alert()).toBeNull();
	});

	it('is the last of three orders, and the one between is never posted', async () => {
		const { posts, answerNext } = await saving();
		await choose(m.notes_sort_name());
		await choose(m.notes_sort_created());

		answerNext('saved');
		await expect.poll(() => posts).toEqual([{ order: 'changed' }, { order: 'created' }]);
		answerNext('saved');
		await expect.poll(() => vi.mocked(invalidate).mock.calls.length).toBe(2);
		await expectChecked(m.notes_sort_created(), m.notes_folder_position_first());
		expect(posts).toHaveLength(2);
	});

	it('is saved when the first one fails, and the check mark stays with the list', async () => {
		const { posts, answerNext } = await saving();
		await expectChecked(m.notes_sort_name(), m.notes_folder_position_first());
		await choice(m.notes_sort_changed()).click();
		expect(posts).toHaveLength(1);

		answerNext('error');
		await expect.poll(() => posts).toEqual([{ order: 'changed' }, { order: 'changed' }]);
		expect(listed()).toEqual(BY_NAME);
		answerNext('saved');
		await expect.poll(listed).toEqual(BY_CHANGE);
		expect(alert()).toBeNull();
	});

	it('is saved when it is the order on screen and the first one fails', async () => {
		const { posts, answerNext } = await saving();
		await choose(m.notes_sort_name());

		answerNext('error');
		await expect.poll(() => posts).toEqual([{ order: 'changed' }, { order: 'name' }]);
		expect(listed()).toEqual(BY_NAME);
		answerNext('saved');
		await expect.poll(() => vi.mocked(invalidate).mock.calls.length).toBe(1);
		expect(alert()).toBeNull();
	});

	it('is saved when the first one succeeds and the list on screen does not change', async () => {
		const { posts, answerNext } = await saving();
		// `invalidate` applies no new data, so the list is still by name.
		vi.mocked(invalidate).mockReset().mockResolvedValue(undefined);
		await choose(m.notes_sort_name());

		answerNext('saved');
		await expect.poll(() => posts).toEqual([{ order: 'changed' }, { order: 'name' }]);
		answerNext('saved');
		await expect.poll(() => vi.mocked(invalidate).mock.calls.length).toBe(2);
		expect(posts).toHaveLength(2);
	});

	it('is not saved again when it is what the first one sent and that succeeded', async () => {
		const { posts, answerNext } = await saving();
		await choose(m.notes_sort_changed());

		answerNext('saved');
		await expect.poll(listed).toEqual(BY_CHANGE);
		await pause();
		expect(posts).toHaveLength(1);
		expect(alert()).toBeNull();
	});

	it('is saved alone when it is of the other group and the first one succeeds', async () => {
		const { posts, answerNext } = await saving();
		await choose(m.notes_folder_position_last());
		expect(posts).toHaveLength(1);

		answerNext('saved');
		await expect.poll(() => posts).toEqual([{ order: 'changed' }, { folderPosition: 'last' }]);
		answerNext('saved');
		await expect.poll(listed).toEqual(['Zelo', 'Ata', 'Casa', 'Skills']);
		await pause();
		expect(posts).toHaveLength(2);
	});

	it('goes in one post with the last of each group', async () => {
		const { posts, answerNext } = await saving();
		await choose(m.notes_folder_position_last());
		await choose(m.notes_sort_name());
		await choose(m.notes_folder_position_mixed());

		answerNext('saved');
		await expect
			.poll(() => posts)
			.toEqual([{ order: 'changed' }, { order: 'name', folderPosition: 'mixed' }]);
		answerNext('saved');
		await expect.poll(listed).toEqual(MIXED);
		await pause();
		expect(posts).toHaveLength(2);
	});

	it('takes the first one with it when that failed and it is of the other group', async () => {
		const { posts, answerNext } = await saving();
		await choose(m.notes_folder_position_last());

		answerNext('error');
		await expect
			.poll(() => posts)
			.toEqual([{ order: 'changed' }, { order: 'changed', folderPosition: 'last' }]);
		answerNext('saved');
		await expect.poll(listed).toEqual(['Zelo', 'Ata', 'Casa', 'Skills']);
		expect(alert()).toBeNull();
		await pause();
		expect(posts).toHaveLength(2);
	});

	it('replaces the one of its group that failed, and takes the other', async () => {
		const { posts, answerNext } = await saving();
		await choose(m.notes_folder_position_last());
		await choose(m.notes_sort_name());

		answerNext('error');
		await expect
			.poll(() => posts)
			.toEqual([{ order: 'changed' }, { order: 'name', folderPosition: 'last' }]);
		answerNext('saved');
		await expect.poll(listed).toEqual(FOLDERS_LAST);
	});

	it('is posted once when every save fails, and the message stays', async () => {
		const { posts, answerNext } = await saving();
		await choose(m.notes_folder_position_last());

		answerNext('error');
		await expect.poll(() => posts.length).toBe(2);
		expect(alert()).toBeNull();
		answerNext('error');
		await expect.element(page.getByRole('alert')).toHaveTextContent(m.notes_action_error());
		await pause();
		expect(posts).toHaveLength(2);
		expect(listed()).toEqual(BY_NAME);
	});
});

const inside = (inner: DOMRect, outer: DOMRect) =>
	inner.left >= outer.left &&
	inner.right <= outer.right &&
	inner.top >= outer.top &&
	inner.bottom <= outer.bottom;
const box = (element: Element) => element.getBoundingClientRect();
/** The only element of the selector that shows: the search and its button are drawn twice. */
const shown = (selector: string) => {
	const visible = [...document.querySelectorAll<HTMLElement>(selector)].filter((el) =>
		el.checkVisibility()
	);
	expect(visible, selector).toHaveLength(1);
	return visible[0];
};

describe('the sort button', () => {
	const locale = getLocale();
	afterEach(() => overwriteGetLocale(() => locale));

	const places = [
		['1280 px', 1280, null, 'notes-card'],
		['1280 px with the narrowest sidebar', 1280, 256, 'notes-card'],
		['390 px with the list open', 390, null, 'notes-aside']
	] as const;

	async function open(width: number, sidebarWidth: number | null) {
		await page.viewport(width, 800);
		await render(Layout, props({}, { sidebarWidth }));
		if (width < 1024) await page.getByTestId('notes-list-toggle').click();
	}

	it.each(places)(
		'is beside the search, as tall as it, at %s',
		async (_, width, sidebarWidth, within) => {
			await open(width, sidebarWidth);
			const sort = box(shown('[data-testid="notes-sort"]'));
			const field = shown('[data-testid="notes-search-input"]').closest(
				'[data-slot="input-group"]'
			)!;
			const search = box(field);
			expect(sort.width).toBe(44);
			expect(sort.height).toBeGreaterThanOrEqual(44);
			expect([sort.top, sort.height]).toEqual([search.top, search.height]);
			expect(sort.left - search.right).toBe(12);
			const around = box(document.querySelector(`[data-testid="${within}"]`)!);
			expect(inside(sort, around)).toBe(true);
			expect(inside(search, around)).toBe(true);
			expect(search.left - around.left).toBe(around.right - sort.right);
			expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);

			// The frame of the app's secondary buttons.
			const look = getComputedStyle(shown('[data-testid="notes-sort"]'));
			const secondary = getComputedStyle(shown('[data-testid="new-folder"]'));
			for (const name of ['borderTopWidth', 'borderTopColor', 'borderTopLeftRadius'] as const)
				expect(look[name], name).toBe(secondary[name]);
		}
	);

	it.each(['en', 'pt-pt'] as const)(
		'leaves room for the words of the search at the narrowest sidebar: %s',
		async (language) => {
			overwriteGetLocale(() => language);
			await open(1280, 256);
			const input = shown('[data-testid="notes-search-input"]') as HTMLInputElement;
			const { font } = getComputedStyle(input);
			await document.fonts.load(font, input.placeholder);
			const pen = document.createElement('canvas').getContext('2d')!;
			pen.font = font;
			// 20 px for the button that clears the field.
			expect(pen.measureText(input.placeholder).width).toBeLessThan(input.clientWidth - 20);
		}
	);

	it.each(places)('comes after the search with the Tab key at %s', async (_, width, sidebar) => {
		await open(width, sidebar);
		shown('[data-testid="notes-search-input"]').focus();
		await userEvent.keyboard('{Tab}');
		await expect.element(button()).toHaveFocus();
		await userEvent.keyboard('{Tab}');
		const next = width < 1024 ? 'new-note' : 'notes-home';
		await expect.element(page.getByTestId(next)).toHaveFocus();
	});

	it('is drawn twice with no repeated id', async () => {
		await open(1280, null);
		expect(document.querySelectorAll('[data-testid="notes-sort"]')).toHaveLength(2);
		const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
		expect(ids).toEqual([...new Set(ids)]);
	});

	it('leaves the whole row to the search when it is hidden, as without scripts', async () => {
		await open(1280, null);
		const sort = shown('[data-testid="notes-sort"]');
		const { right } = box(sort);
		sort.style.display = 'none';
		expect(box(shown('[data-testid="notes-search-wide"]')).right).toBe(right);
	});

	it.each(
		places.flatMap(([name, width, sidebar]) =>
			(['en', 'pt-pt'] as const).map((language) => [name, language, width, sidebar] as const)
		)
	)('opens a menu below it, inside the screen, at %s: %s', async (_, language, width, sidebar) => {
		overwriteGetLocale(() => language);
		await open(width, sidebar);
		await button().click();
		const menu = page.getByRole('menu', { name: m.notes_sort() });
		await expect.element(menu).toBeVisible();
		await Promise.all(
			menu
				.element()
				.getAnimations()
				.map((a) => a.finished)
		);
		const list = box(menu.element());
		const sort = box(button().element());
		const screen = new DOMRect(0, 0, width, 800);
		expect(list.top).toBe(sort.bottom + 4);
		expect(inside(list, screen)).toBe(true);
		expect(Math.abs(list.right - sort.right)).toBeLessThanOrEqual(1);
		expect(menu.element().scrollHeight).toBe(menu.element().clientHeight);
		const items = page.getByRole('menuitemradio').elements();
		expect(items).toHaveLength(NOTE_ORDERS.length + FOLDER_POSITIONS.length);
		for (const item of items) {
			expect(box(item).height).toBeGreaterThanOrEqual(width < 640 ? 44 : 40);
			expect(inside(box(item), list)).toBe(true);
		}
	});

	it('opens on a press and names itself on hover', async () => {
		await render(Layout, props());
		await userEvent.hover(button());
		await expect.element(page.getByRole('tooltip')).toHaveTextContent(m.notes_sort());
		await button().click();
		await expect.element(page.getByRole('menu')).toBeVisible();
		await expect.element(button()).toHaveAttribute('aria-expanded', 'true');
	});
});
