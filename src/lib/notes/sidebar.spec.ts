import { describe, expect, it } from 'vitest';
import { backTo, sidebarCookie, sidebarState } from './sidebar.ts';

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
