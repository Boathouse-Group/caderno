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
		folders: [{ path: 'Casa', isPrivate: false, isProtected: false, kind: null }],
		order: 'name',
		notes: [{ path: 'Casa/Obras.md' }],
		builtInSkills: [],
		targets: ['Casa'],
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

/** A drag of the handle by `dx`, as the browser sends it, with a frame for each move. */
async function drag(dx: number, { pointerType = 'mouse', end = 'pointerup' } = {}) {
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
	const frame = () => new Promise((done) => requestAnimationFrame(() => done(null)));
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
		expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
			document.documentElement.clientWidth
		);
		await page.viewport(1000, 800);
		await userEvent.click(byId('notes-list-toggle'));
		expect(panel().checkVisibility()).toBe(true);
		expect(handle().checkVisibility()).toBe(false);
	});
});
