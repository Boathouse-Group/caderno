import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ICON_NAMES, ICON_TYPES, isIconName, isIconPath } from '#lib/icons.ts';
import { GET } from '../../routes/[icon=icon]/+server';
import { params } from '../../params';
import { parseIconDir } from '../../env';
import { iconResponse } from './icons';

/** Whether the route parameter `icon` matches a path segment. */
const match = (segment: string) =>
	!(params.icon['~standard'].validate(segment) as { issues?: unknown }).issues;

const PNG = [0x89, 0x50, 0x4e, 0x47];

const dirs: string[] = [];

/** A directory with every icon file, each holding its own name, unless some are left out. */
function iconDir(leaveOut: string[] = []): string {
	const dir = mkdtempSync(path.join(tmpdir(), 'icons-'));
	dirs.push(dir);
	for (const name of ICON_NAMES) {
		if (!leaveOut.includes(name)) writeFileSync(path.join(dir, name), `custom ${name}`);
	}
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the default icons', () => {
	it('serve every file with its content type and a cache lifetime', async () => {
		for (const name of ICON_NAMES) {
			const response = await iconResponse(name, undefined);
			expect(response?.status, name).toBe(200);
			expect(response?.headers.get('content-type'), name).toBe(ICON_TYPES[name]);
			expect(response?.headers.get('cache-control'), name).toMatch(/^public, max-age=\d+$/);
			expect((await response!.arrayBuffer()).byteLength, name).toBeGreaterThan(100);
		}
	});

	it('are real images: SVG markup, PNG signatures and an ICO of 16, 32 and 48 px', async () => {
		for (const name of ['favicon.svg', 'icon.svg'] as const) {
			const svg = await (await iconResponse(name, undefined))!.text();
			expect(svg, name).toContain('<svg');
			expect(svg, name).toContain('viewBox="6 22 62 62"');
		}
		for (const name of ['favicon-48.png', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png']) {
			const bytes = new Uint8Array(await (await iconResponse(name, undefined))!.arrayBuffer());
			expect([...bytes.slice(0, 4)], name).toEqual(PNG);
		}
		const ico = new DataView(await (await iconResponse('favicon.ico', undefined))!.arrayBuffer());
		expect([ico.getUint16(0, true), ico.getUint16(2, true)]).toEqual([0, 1]);
		const count = ico.getUint16(4, true);
		const sizes = Array.from({ length: count }, (_, i) => ico.getUint8(6 + 16 * i));
		expect(sizes).toEqual([16, 32, 48]);
		for (let i = 0; i < count; i++) {
			const offset = ico.getUint32(6 + 16 * i + 12, true);
			expect(ico.getUint32(offset), `entry ${i}`).toBe(0x89504e47);
		}
	});

	it('come from the route, and a name that is not an icon is not found', async () => {
		const request = (icon: string) =>
			({ params: { icon } }) as unknown as Parameters<typeof GET>[0];
		const response = await GET(request('favicon.ico'));
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('image/x-icon');
		expect(await iconResponse('robots.txt', undefined)).toBeNull();
		await expect(GET(request('robots.txt'))).rejects.toMatchObject({ status: 404 });
	});
});

describe('the icons of APP_ICON_DIR', () => {
	it('replace every default, with the same content types', async () => {
		const dir = iconDir();
		for (const name of ICON_NAMES) {
			const response = await iconResponse(name, dir);
			expect(await response!.text(), name).toBe(`custom ${name}`);
			expect(response!.headers.get('content-type'), name).toBe(ICON_TYPES[name]);
			expect(response!.headers.get('cache-control'), name).toMatch(/^public, max-age=\d+$/);
		}
	});

	it('answer not found for a file that is gone since the start, and never fall back to Caderno', async () => {
		const dir = iconDir();
		rmSync(path.join(dir, 'favicon.ico'));
		expect(await iconResponse('favicon.ico', dir)).toBeNull();
	});

	it('serve no file outside the icon names', async () => {
		const dir = iconDir();
		writeFileSync(path.join(dir, 'secret.txt'), 'secret');
		expect(await iconResponse('secret.txt', dir)).toBeNull();
		expect(await iconResponse('../secret.txt', dir)).toBeNull();
	});
});

describe('APP_ICON_DIR validation', () => {
	it('is unset or empty for the Caderno icons', () => {
		expect(parseIconDir(undefined)).toBeUndefined();
		expect(parseIconDir('')).toBeUndefined();
		expect(parseIconDir('  ')).toBeUndefined();
	});

	it('returns the absolute path of a directory that holds every file', () => {
		const dir = iconDir();
		expect(parseIconDir(dir)).toBe(dir);
	});

	it('stops the start for a directory that is missing or is a file', () => {
		const dir = iconDir();
		expect(() => parseIconDir(path.join(dir, 'nowhere'))).toThrow('APP_ICON_DIR');
		expect(() => parseIconDir(path.join(dir, 'icon.svg'))).toThrow('is not a directory');
	});

	it('names each file that is missing, a subdirectory or empty', () => {
		const dir = iconDir(['favicon.ico', 'icon-512.png']);
		expect(() => parseIconDir(dir)).toThrow('lacks favicon.ico, icon-512.png');
		mkdirSync(path.join(dir, 'favicon.ico'));
		writeFileSync(path.join(dir, 'icon-512.png'), '');
		expect(() => parseIconDir(dir)).toThrow('lacks favicon.ico, icon-512.png');
	});
});

describe('the icon names', () => {
	it('match the route parameter and the request paths, and nothing else', () => {
		for (const name of ICON_NAMES) {
			expect(match(name), name).toBe(true);
			expect(isIconPath(`/${name}`), name).toBe(true);
		}
		for (const other of ['robots.txt', 'notes', 'constructor', '__proto__', 'icon.svg/', '']) {
			expect(isIconName(other), other).toBe(false);
			expect(match(other), other).toBe(false);
		}
		expect(isIconPath('/notes/icon.svg')).toBe(false);
		expect(isIconPath('favicon.ico')).toBe(false);
	});
});
