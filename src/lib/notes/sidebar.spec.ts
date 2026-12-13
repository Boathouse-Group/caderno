import { describe, expect, it } from 'vitest';
import {
	backTo,
	clampSidebarWidth,
	sidebarCookie,
	sidebarState,
	sidebarWidth,
	sidebarWidthCookie,
	sidebarWidthRem
} from './sidebar.ts';

const base = new URL('https://caderno.test/notes-sidebar');

describe('backTo', () => {
	it('keeps a path of this origin, with its query', () => {
		expect(backTo('/notes/Casa/Obras.md', base, '/notes')).toBe('/notes/Casa/Obras.md');
		expect(backTo('/search?q=obras', base, '/notes')).toBe('/search?q=obras');
	});

	it('sends anything else to the fallback', () => {
		for (const value of [
			'https://elsewhere.test/notes',
			'//elsewhere.test/notes',
			'/\\elsewhere.test/notes',
			'http://[',
			'',
			null,
			42
		]) {
			expect(backTo(value, base, '/notes')).toBe('/notes');
		}
	});

	it('drops a fragment', () => {
		expect(backTo('/trash#top', base, '/notes')).toBe('/trash');
	});
});

describe('sidebarState', () => {
	it('reads only the two known states', () => {
		expect(sidebarState('open')).toBe('open');
		expect(sidebarState('collapsed')).toBe('collapsed');
		expect(sidebarState('closed')).toBeNull();
		expect(sidebarState(undefined)).toBeNull();
	});
});

describe('sidebarCookie', () => {
	it('lasts a year on every path, and is secure on HTTPS', () => {
		expect(sidebarCookie('collapsed', true)).toBe(
			'notes-sidebar=collapsed; Path=/; Max-Age=31536000; SameSite=Lax; Secure'
		);
		expect(sidebarCookie('open', false)).toBe(
			'notes-sidebar=open; Path=/; Max-Age=31536000; SameSite=Lax'
		);
	});
});

describe('the sidebar width', () => {
	it('is read back only as a whole number between the limits', () => {
		expect(sidebarWidth('256')).toBe(256);
		expect(sidebarWidth('301')).toBe(301);
		expect(sidebarWidth('448')).toBe(448);
		for (const value of [
			'255',
			'449',
			'999',
			'-300',
			'0300',
			'300.5',
			'3e2',
			' 300',
			'300px',
			'300;color:red',
			'300rem;background:url(//elsewhere.test)',
			'',
			'NaN',
			300,
			null,
			undefined
		]) {
			expect(sidebarWidth(value), String(value)).toBeNull();
		}
	});

	it('stays between the limits, as a whole number, wherever the person drags', () => {
		expect(clampSidebarWidth(-40)).toBe(256);
		expect(clampSidebarWidth(5000)).toBe(448);
		expect(clampSidebarWidth(300.4)).toBe(300);
	});

	it('is written in rem, so it grows with the text size of the browser', () => {
		expect(sidebarWidthRem(288)).toBe('18rem');
		expect(sidebarWidthRem(301)).toBe('18.8125rem');
	});

	it("is kept in a cookie of its own, with the state cookie's options", () => {
		expect(sidebarWidthCookie(320, true)).toBe(
			'notes-sidebar-width=320; Path=/; Max-Age=31536000; SameSite=Lax; Secure'
		);
	});
});
