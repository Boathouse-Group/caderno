import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
	databaseUrlFromParts,
	readSettingsFile,
	serverEnvironment,
	writeSettingsFile
} from './settings-file.ts';

const dir = mkdtempSync(path.join(tmpdir(), 'settings-file-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('settings file', () => {
	it('reads nothing when the file does not exist yet', () => {
		expect(readSettingsFile(path.join(dir, 'missing.json'))).toEqual({});
	});

	it('writes a file only its owner can read, and reads back the string values', () => {
		const file = path.join(dir, 'nested', 'settings.json');
		writeSettingsFile(file, { ORIGIN: 'https://notes.example.com', SMTP_PASS: 'p"w,\n' });
		expect(statSync(file).mode & 0o777).toBe(0o600);
		expect(readSettingsFile(file)).toEqual({
			ORIGIN: 'https://notes.example.com',
			SMTP_PASS: 'p"w,\n'
		});
	});

	it('refuses a file that is not a JSON object', () => {
		const file = path.join(dir, 'array.json');
		writeFileSync(file, '[1]');
		expect(() => readSettingsFile(file)).toThrow(/JSON object/);
	});
});

describe('serverEnvironment', () => {
	it('generates an auth secret once and defaults the address to localhost', () => {
		const { env, saved, secretGenerated } = serverEnvironment({ PORT: '3917' }, {}, '/data/s.json');
		expect(secretGenerated).toBe(true);
		expect(saved.BETTER_AUTH_SECRET).toMatch(/^[0-9a-f]{64}$/);
		expect(env.BETTER_AUTH_SECRET).toBe(saved.BETTER_AUTH_SECRET);
		expect(env.ORIGIN).toBe('http://localhost:3917');
		expect(env).toMatchObject({
			SETTINGS_FILE: '/data/s.json',
			SETTINGS_FROM_ENV: '',
			SETTINGS_RESTART: 'on',
			AUTH_SECRET_FROM_FILE: 'on'
		});

		const again = serverEnvironment({}, saved, '/data/s.json');
		expect(again.secretGenerated).toBe(false);
		expect(again.env.BETTER_AUTH_SECRET).toBe(saved.BETTER_AUTH_SECRET);
		expect(again.env.AUTH_SECRET_FROM_FILE).toBe('on');
	});

	it('lets the environment win over saved values and names the pinned settings', () => {
		const { env } = serverEnvironment(
			{
				ORIGIN: 'https://pinned.example.com',
				SMTP_HOST: 'smtp.pinned.example.com',
				BETTER_AUTH_SECRET: 'x'.repeat(40)
			},
			{ ORIGIN: 'https://saved.example.com', PUBLIC_APP_NAME: 'Saved name' },
			'/data/s.json'
		);
		expect(env.ORIGIN).toBe('https://pinned.example.com');
		expect(env.PUBLIC_APP_NAME).toBe('Saved name');
		expect(env.SMTP_HOST).toBe('smtp.pinned.example.com');
		expect(env.SETTINGS_FROM_ENV).toBe('ORIGIN,SMTP_HOST');
	});

	it('treats empty variables as not set, as a Compose file passes them through', () => {
		const empty = {
			BETTER_AUTH_SECRET: '',
			ORIGIN: '',
			SMTP_HOST: '',
			SMTP_PORT: '',
			PUBLIC_APP_NAME: '',
			PORT: '3917'
		};
		const first = serverEnvironment(empty, {}, '/data/s.json');
		expect(first.secretGenerated).toBe(true);
		expect(first.env.BETTER_AUTH_SECRET).toMatch(/^[0-9a-f]{64}$/);
		expect(first.env.ORIGIN).toBe('http://localhost:3917');
		expect(first.env.SETTINGS_FROM_ENV).toBe('');
		expect(first.env.SMTP_HOST).toBeUndefined();

		const saved = { BETTER_AUTH_SECRET: 'a'.repeat(64), ORIGIN: 'https://saved.example.com' };
		const again = serverEnvironment(empty, saved, '/data/s.json');
		expect(again.secretGenerated).toBe(false);
		expect(again.env.BETTER_AUTH_SECRET).toBe('a'.repeat(64));
		expect(again.env.ORIGIN).toBe('https://saved.example.com');
		expect(again.env.SETTINGS_FROM_ENV).toBe('');
		expect(again.env.AUTH_SECRET_FROM_FILE).toBe('on');
	});

	it('keeps a secret passed from the host, as an upgraded Compose install does', () => {
		const { env, secretGenerated } = serverEnvironment(
			{ BETTER_AUTH_SECRET: 'host-secret-'.repeat(4), ORIGIN: 'https://notes.example.com' },
			{},
			'/data/s.json'
		);
		expect(secretGenerated).toBe(false);
		expect(env.BETTER_AUTH_SECRET).toBe('host-secret-'.repeat(4));
		expect(env.SETTINGS_FROM_ENV).toBe('ORIGIN');
		expect(env.AUTH_SECRET_FROM_FILE).toBe('');
	});
});

describe('database URL from parts', () => {
	it('percent-encodes a password that is not URL-safe', () => {
		const password = 'p@ss:w/rd#?% x';
		const url = databaseUrlFromParts({ DB_HOST: 'db', DB_PASSWORD: password });
		expect(url).toBe(`postgres://notebook:${encodeURIComponent(password)}@db:5432/notebook`);
		const parsed = new URL(url!);
		expect(decodeURIComponent(parsed.password)).toBe(password);
		expect(parsed.host).toBe('db:5432');
		expect(parsed.pathname).toBe('/notebook');
	});

	it('is used only when DATABASE_URL is not set', () => {
		const parts = { DB_HOST: 'db', DB_PASSWORD: 'a b' };
		expect(serverEnvironment(parts, {}, 'f').env.DATABASE_URL).toBe(
			'postgres://notebook:a%20b@db:5432/notebook'
		);
		expect(
			serverEnvironment({ ...parts, DATABASE_URL: 'postgres://x@y/z' }, {}, 'f').env.DATABASE_URL
		).toBe('postgres://x@y/z');
		expect(serverEnvironment({}, {}, 'f').env.DATABASE_URL).toBeUndefined();
		expect(databaseUrlFromParts({})).toBeUndefined();
	});
});
