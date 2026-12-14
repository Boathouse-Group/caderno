import { createRawSnippet } from 'svelte';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import '@fontsource-variable/dm-sans';
import '../layout.css';
import Layout from './+layout.svelte';
import type { LayoutData, LayoutProps } from './$types';

// The layout runs outside the app: no navigation, the start page on screen.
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

const KEY = 'notes-sidebar-width';

function props(over: Partial<LayoutData> = {}): LayoutProps {
	const data = {
		folders: [{ path: 'Casa', isPrivate: false, isProtected: false, shared: null }],
		order: 'name',
		folderPosition: 'first',
		notes: [{ path: 'Casa/Obras.md' }],
		builtInSkills: [],
		targets: [{ path: 'Casa', shared: null }],
		sidebar: null,
		sidebarWidth: null,
		stamp: 's',
		...over
	} as unknown as LayoutData;
	const children = createRawSnippet(() => ({ render: () => '<h1>Nota</h1>' }));
	return { data, children, params: {} };
}

const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const handle = () => byId('sidebar-handle');
const panel = () => document.querySelector<HTMLElement>('#notes-panel')!;
const columnLeft = () => document.querySelector('h1')!.parentElement!.getBoundingClientRect().left;
const cookie = (name: string) =>
	document.cookie
		.split('; ')
		.find((c) => c.startsWith(`${name}=`))
		?.slice(name.length + 1);

const frame = () => new Promise((done) => requestAnimationFrame(() => done(null)));

/** Sends the pointer events of a press on the handle, from where the handle is now. */
function pointer(pointerType = 'mouse') {
	const box = handle().getBoundingClientRect();
	const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
	const send = (target: EventTarget, type: string, x: number) =>
		target.dispatchEvent(
			new PointerEvent(type, {
				bubbles: true,
				cancelable: true,
				isPrimary: true,
				pointerId: 1,
				pointerType,
				button: type === 'pointermove' ? -1 : 0,
				buttons: type === 'pointerup' ? 0 : 1,
				clientX: x,
				clientY: at.y
			})
		);
	return { at, send };
}

/** A drag of the handle by `dx`, as the browser sends it, with a frame for each move. */
async function drag(dx: number, { pointerType = 'mouse', end = 'pointerup' } = {}) {
	const { at, send } = pointer(pointerType);
	send(handle(), 'pointerdown', at.x);
	send(document, 'pointermove', at.x + dx / 2);
	await frame();
	const during = cookie(KEY);
	send(document, 'pointermove', at.x + dx);
	await frame();
	if (end === 'Escape') {
		document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
	} else {
		send(document, end, at.x + dx);
	}
	await frame();
	return { during };
}

beforeEach(async () => {
	localStorage.clear();
	for (const name of [KEY, 'notes-sidebar']) document.cookie = `${name}=; Path=/; Max-Age=0`;
	await page.viewport(1280, 900);
	// The view's check for changes has no server to ask here.
	vi.spyOn(window, 'fetch').mockResolvedValue(new Response(null, { status: 401 }));
});

describe('the width of the sidebar', () => {
	it('is 288 px without a choice, and the width the server read with one', async () => {
		const screen = await render(Layout, props());
		expect(panel().getBoundingClientRect().width).toBe(288);
		await screen.unmount();
		await render(Layout, props({ sidebarWidth: 400 }));
		expect(panel().getBoundingClientRect().width).toBe(400);
		expect(handle().getAttribute('aria-valuenow')).toBe('400');
		expect(localStorage.getItem(KEY)).toBe('400');
	});

	it.each(['mouse', 'touch'])('follows a %s drag and is kept at its end', async (pointerType) => {
		await render(Layout, props());
		const left = columnLeft();
		const { during } = await drag(60, { pointerType });
		expect(during).toBeUndefined();
		expect(panel().getBoundingClientRect().width).toBe(348);
		expect(columnLeft()).toBe(left + 60);
		expect(cookie(KEY)).toBe('348');
		expect(localStorage.getItem(KEY)).toBe('348');
	});

	it('stops at its limits', async () => {
		await render(Layout, props());
		await drag(900);
		expect(panel().getBoundingClientRect().width).toBe(448);
		expect(cookie(KEY)).toBe('448');
		await drag(-900);
		expect(panel().getBoundingClientRect().width).toBe(256);
		expect(cookie(KEY)).toBe('256');
	});

	it('goes back with Escape during a drag, and nothing is kept', async () => {
		await render(Layout, props());
		await drag(60, { end: 'Escape' });
		expect(panel().getBoundingClientRect().width).toBe(288);
		expect(cookie(KEY)).toBeUndefined();
		expect(localStorage.getItem(KEY)).toBeNull();
	});

	it('goes back when the browser takes the touch over, and nothing is kept', async () => {
		await render(Layout, props());
		await drag(60, { pointerType: 'touch', end: 'pointercancel' });
		expect(panel().getBoundingClientRect().width).toBe(288);
		expect(cookie(KEY)).toBeUndefined();
		expect(localStorage.getItem(KEY)).toBeNull();
	});

	it('stays inside a phone screen with the list open, however long a name is', async () => {
		await page.viewport(390, 800);
		const name = 'Comparação detalhada dos frigoríficos e das arcas congeladoras da casa';
		await render(Layout, props({ notes: [{ path: `${name}.md` }] as LayoutData['notes'] }));
		await page.getByTestId('notes-list-toggle').click();
		await expect.element(page.getByRole('link', { name })).toBeVisible();
		expect(panel().getBoundingClientRect().right).toBeLessThanOrEqual(390);
		expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(390);
		const list = document.querySelector('#notes-sidebar')!;
		expect(list.scrollWidth).toBe(list.clientWidth);
		const text = page.getByText(name, { exact: true }).element();
		expect(text.scrollWidth).toBeGreaterThan(text.clientWidth);
	});

	it('leaves vertical panning of the handle to the browser', async () => {
		await render(Layout, props());
		expect(getComputedStyle(handle()).touchAction).toBe('pan-y');
	});

	it('counts 16 px to a rem at any text size of the page', async () => {
		document.documentElement.style.fontSize = '18px';
		try {
			await render(Layout, props());
			expect(panel().getBoundingClientRect().width).toBe(324);
			await drag(72);
			// The handle follows the pointer: 72 px of the screen are 4 rem, or 64 of the width's units.
			expect(panel().getBoundingClientRect().width).toBe(396);
			expect(handle().getAttribute('aria-valuenow')).toBe('352');
			expect(cookie(KEY)).toBe('352');
		} finally {
			document.documentElement.style.fontSize = '';
		}
	});

	it('is not replaced by a refresh of the data that carries an older width', async () => {
		const screen = await render(Layout, props());
		await drag(60);
		expect(cookie(KEY)).toBe('348');
		const { at, send } = pointer();
		send(handle(), 'pointerdown', at.x);
		send(document, 'pointermove', at.x + 40);
		await frame();
		expect(panel().getBoundingClientRect().width).toBe(388);
		await screen.rerender(props({ sidebarWidth: 348 }));
		send(document, 'pointerup', at.x + 40);
		await frame();
		expect(panel().getBoundingClientRect().width).toBe(388);
		expect(cookie(KEY)).toBe('388');
		expect(localStorage.getItem(KEY)).toBe('388');
	});

	it('is not replaced by a refresh of the data after a key or a width from the storage', async () => {
		const screen = await render(Layout, props());
		handle().focus();
		await userEvent.keyboard('{ArrowRight}');
		await screen.rerender(props({ sidebarWidth: 400 }));
		expect(panel().getBoundingClientRect().width).toBe(304);
		await screen.unmount();

		document.cookie = `${KEY}=; Path=/; Max-Age=0`;
		localStorage.setItem(KEY, '320');
		const restored = await render(Layout, props());
		expect(panel().getBoundingClientRect().width).toBe(320);
		await restored.rerender(props({ sidebarWidth: 400 }));
		expect(panel().getBoundingClientRect().width).toBe(320);
	});

	it('changes with the keyboard and is kept', async () => {
		await render(Layout, props());
		handle().focus();
		await userEvent.keyboard('{ArrowRight}');
		expect(panel().getBoundingClientRect().width).toBe(304);
		expect(cookie(KEY)).toBe('304');
		await userEvent.keyboard('{End}');
		expect(cookie(KEY)).toBe('448');
	});

	it('comes back from the storage without the cookie, unless the stored value is no width', async () => {
		localStorage.setItem(KEY, '320');
		const screen = await render(Layout, props());
		expect(panel().getBoundingClientRect().width).toBe(320);
		expect(cookie(KEY)).toBe('320');
		await screen.unmount();

		document.cookie = `${KEY}=; Path=/; Max-Age=0`;
		localStorage.setItem(KEY, '9rem;color:red');
		await render(Layout, props());
		expect(panel().getBoundingClientRect().width).toBe(288);
		expect(byId('notebook').getAttribute('style')).toBe('--sidebar-width: 18rem;');
	});
});

/** How far to the side the panel's running slide starts and ends. */
function slide(): number[] {
	const transition = panel()
		.getAnimations()
		.find((a) => a instanceof CSSTransition && a.transitionProperty === 'transform');
	const frames = (transition?.effect as KeyframeEffect | undefined)?.getKeyframes() ?? [];
	return frames.map((f) => new DOMMatrix(String(f.transform)).m41);
}

describe('the sidebar at every width', () => {
	it.each([256, 288, 448])('collapses and reopens at %i px', async (width) => {
		await render(Layout, props({ sidebarWidth: width }));
		const left = columnLeft();
		// It goes to the side by what its column loses, and comes back from there.
		byId('sidebar-toggle').click();
		expect(slide()).toEqual([0, 40 - width]);
		await expect.poll(() => getComputedStyle(panel()).display).toBe('none');
		expect(handle().checkVisibility()).toBe(false);
		await expect.poll(columnLeft).toBe(left - (width - 40));
		byId('sidebar-toggle').click();
		expect(slide()).toEqual([40 - width, 0]);
		await expect.poll(columnLeft).toBe(left);
		expect(panel().getBoundingClientRect().width).toBe(width);
	});

	it.each([
		['New note', 'New folder', 'en'],
		['Nova nota', 'Nova pasta', 'pt-PT']
	])('keeps "%s" and "%s" on one line inside their buttons at the minimum', async (...args) => {
		const [note, folder, lang] = args;
		document.documentElement.lang = lang;
		const { overwriteGetLocale } = await import('#lib/paraglide/runtime.js');
		overwriteGetLocale(() => (lang === 'en' ? 'en' : 'pt-pt'));
		await render(Layout, props({ sidebarWidth: 256 }));
		await document.fonts.load('600 14px "DM Sans Variable"', note + folder);
		expect(document.fonts.check('600 14px "DM Sans Variable"', note + folder)).toBe(true);
		for (const [id, label] of [
			['new-note', note],
			['new-folder', folder]
		]) {
			const button = byId(id);
			expect(button.textContent?.trim()).toBe(label);
			const words = document.createRange();
			words.selectNodeContents(button);
			const text = words.getBoundingClientRect();
			const box = button.getBoundingClientRect();
			expect(text.left - box.left, `${label}: room on the left`).toBeGreaterThanOrEqual(8);
			expect(box.right - text.right, `${label}: room on the right`).toBeGreaterThanOrEqual(8);
			expect(box.height, label).toBeLessThanOrEqual(44);
		}
	});

	it('has no handle below 1024 px, where the widest sidebar still fits from', async () => {
		await page.viewport(1024, 800);
		await render(Layout, props({ sidebarWidth: 448 }));
		expect(handle().checkVisibility()).toBe(true);
		// The grid clips its overflow, so scrollWidth cannot see it: the boxes are compared instead.
		const viewport = document.documentElement.clientWidth;
		const column = document.querySelector('h1')!.parentElement!.getBoundingClientRect();
		expect(panel().getBoundingClientRect().width).toBe(448);
		expect(panel().getBoundingClientRect().right).toBeLessThanOrEqual(column.left);
		expect(column.left).toBeLessThan(column.right);
		expect(column.right).toBeLessThanOrEqual(viewport);
		await page.viewport(1000, 800);
		await userEvent.click(byId('notes-list-toggle'));
		expect(panel().checkVisibility()).toBe(true);
		expect(handle().checkVisibility()).toBe(false);
	});
});

describe('the rows of the tree', () => {
	const DEEP = 'A/B/C/D/E/F';
	const notes = [
		'Obras.md',
		'Casa/Nota.md',
		'Casa/Sala/Nota.md',
		'Skills/tom.md',
		'Skills/Antigas/Cartas.md',
		`${DEEP}/Nota.md`,
		`${DEEP}/Skills/regras.md`,
		`${DEEP}/Skills/Antigas/Cartas.md`
	].map((path) => ({ path })) as LayoutData['notes'];

	async function open(width: number, over: Partial<LayoutData> = {}) {
		await page.viewport(width, 900);
		await render(Layout, props({ folders: [], notes, sidebarWidth: 256, ...over }));
		if (width < 1024) byId('notes-list-toggle').click();
		for (const details of document.querySelectorAll('#notes-sidebar details'))
			(details as HTMLDetailsElement).open = true;
		await frame();
	}

	/** Where the parts of a row start. A folder's first icon is its arrow. */
	function starts(row: Element) {
		const icon = row.querySelectorAll('svg')[row.matches('summary') ? 1 : 0];
		return {
			icon: icon.getBoundingClientRect().left,
			name: row.querySelector('.truncate')!.getBoundingClientRect().left,
			row: row.getBoundingClientRect().left,
			end: row.getBoundingClientRect().right
		};
	}

	it.each([1280, 390])(
		'line up the icons and names of notes and folders at every level at %i px',
		async (width) => {
			await open(width, { builtInSkills: ['note-conventions'] });
			// The folder, the plain note, the person's skill or the built-in one of each level.
			const levels: Record<string, string[]> = {
				'the top': ['Casa', 'Obras'],
				'level 1': ['Sala', 'Nota'],
				'level 1 of the skills': ['Antigas', 'tom', 'note-conventions'],
				'level 6': ['Skills', 'Nota'],
				'level 7, of skills': ['Antigas', 'regras']
			};
			const lists = [...document.querySelectorAll('#notes-sidebar ul')].map((list) =>
				[...list.querySelectorAll(':scope > li > details > summary, :scope > li > a')].filter(
					(row) => !row.matches('[data-testid="folder-link"]')
				)
			);
			const nameOf = (row: Element) => row.querySelector('.truncate')!.firstChild!.textContent;
			for (const [level, names] of Object.entries(levels)) {
				const list = lists.find((rows) => {
					const all = rows.map(nameOf);
					return names.every((name) => all.includes(name));
				})!;
				const [folder, ...others] = names.map((name) =>
					starts(list.find((row) => nameOf(row) === name)!)
				);
				for (const other of others) expect(other, level).toEqual(folder);
			}
		}
	);

	it.each([1280, 390])('line up with Home and the places after them at %i px', async (width) => {
		await open(width);
		const top = starts(page.getByRole('link', { name: 'Obras' }).element());
		const around = document.querySelectorAll(
			'[data-testid="notes-home"], [data-testid="notes-places"] a'
		);
		expect(around).toHaveLength(3);
		for (const row of around) expect(starts(row)).toEqual(top);
	});

	it.each([1280, 390])('cut a long name and show it on hover at %i px', async (width) => {
		const name = 'Comparação detalhada dos frigoríficos e das arcas congeladoras da casa';
		await open(width, { notes: [{ path: `${DEEP}/${name}.md` }] as LayoutData['notes'] });
		const text = page.getByText(name, { exact: true });
		expect(text.element().scrollWidth).toBeGreaterThan(text.element().clientWidth);
		expect(text.element().clientWidth).toBeGreaterThan(40);
		await userEvent.hover(text);
		await expect.element(text).toHaveAttribute('title', name);
		const list = document.querySelector('#notes-sidebar')!;
		expect(list.scrollWidth).toBe(list.clientWidth);
	});
});
