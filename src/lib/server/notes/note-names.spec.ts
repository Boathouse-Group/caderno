import { isRedirect } from '@sveltejs/kit';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { encodeNotePath, folderHref, noteHref } from '#lib/notes/href.ts';
import { noteActionMessage } from '#lib/notes/actions.ts';
import { db, runMigrations } from '#lib/server/db/index.ts';
import { logger } from '#lib/server/logger.ts';
import { folder, note, user } from '#lib/server/db/schema.ts';
import { noteUrl } from '#lib/server/emails/send.ts';
import { buildMcpServer } from '#lib/server/mcp/server.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { actions as listActions } from '../../../routes/(notebook)/notes/+page.server';
import { load as loadNote } from '../../../routes/(notebook)/notes/[...path]/+page.server';
import {
	assertNewPath,
	NoteError,
	normalizeNotePath,
	siteScope,
	type NoteErrorReason,
	type Scope
} from './scope';
import { folderIdsByPath } from './service';
import { actionError, childPath } from './site';
import { attachmentName, exportNotebook, importZip } from './transfer';
import * as ws from './workspace';

/*
 * The address of a note is its path, so every name a note may have must reach that note from
 * every place: the site, a link, the connector, a share, an export and an import. A name the
 * rules refuse is refused with a reason. The rules are decision 0137.
 */

/** Characters by code point: written as themselves, most would be invisible here. */
const u = (...codes: number[]) => String.fromCodePoint(...codes);
const ZWJ = u(0x200d);
const ZWNJ = u(0x200c);
/** "café" with the accent as a separate mark (NFD), as macOS zips hold it. */
const CAFE_NFD = `cafe${u(0x301)}`;
const CAFE_NFD_UPPER = `Cafe${u(0x301)}`;

const unlimited: PlansConfig = {
	defaultPlan: 'free',
	plans: {
		free: {
			notes: null,
			notesPerAcceptedInvite: 0,
			notesMax: null,
			assistants: null,
			historyDays: null,
			sharedFolders: null,
			warnAtNotes: [],
			checkout: false
		}
	},
	teams: {
		memberPlan: 'free',
		minSeats: 3,
		maxSeats: 8,
		trial: { days: 21, seats: 4 },
		checkout: false
	}
};

beforeEach(() => setPlansConfigForTests(unlimited));
afterEach(() => setPlansConfigForTests(undefined));

/** Names a note keeps exactly as typed, with its address, links and copies. */
const KEPT = [
	'what?',
	'100%',
	'a & b',
	'1+1=2',
	'C++ notes',
	'v1.2',
	'a..b',
	'ends with a dot.',
	'a: b',
	'a; b',
	'a < b > c',
	'say "hi"',
	"it's",
	'x~y',
	'$5 = €4',
	'many    spaces inside',
	'café',
	'Ünïcödé ÅÉØ',
	'🎉 party',
	`${u(0x1f468)}${ZWJ}${u(0x1f469)}${ZWJ}${u(0x1f467)} family`,
	`${u(0x1f3f3, 0xfe0f)}${ZWJ}${u(0x1f308)} flag`,
	`${u(0x1f3f4, 0xe0067, 0xe0062, 0xe0065, 0xe006e, 0xe0067, 0xe007f)} England`,
	`${u(0x2764, 0xfe0f)} love`,
	`${u(0x31, 0xfe0f, 0x20e3)} first`,
	`${u(0x1f469, 0x1f3fd)}${ZWJ}${u(0x1f4bb)} at work`,
	`می${ZWNJ}خواهم`,
	'שלום עולם',
	'مرحبا',
	'日本語のノート',
	'%2e%2e',
	'%252F',
	'a%2Fb',
	'%41',
	'edit',
	'history',
	'api',
	'new',
	'notes',
	'folder',
	'__data.json',
	'__route.js',
	'page.html',
	'+page'
];

/** Names that markdown reads as formatting inside `[[…]]`: every operation but the link. */
const KEPT_UNLINKABLE = ['*stars*', 'x<y>z', 'a&amp;b', 'a `code` b'];

/** Refused wherever a path is given. */
const REFUSED = [
	'',
	'a#b',
	'a[b',
	'a]b',
	'a|b',
	'a^b',
	'.',
	'..',
	'../x',
	'a/../b',
	'a//b',
	'@x',
	'a\u0000b',
	'a\nb',
	'a\tb',
	'a\ud800b'
];

/** Refused for a new note or folder; a path stored before the rule still opens. */
const REFUSED_NEW: [string, NoteErrorReason][] = [
	['.hidden', 'dot_name'],
	['...', 'dot_name'],
	['.md', 'dot_name'],
	[`a${u(0x200b)}b`, 'invisible'],
	[`a${u(0x202e)}b`, 'invisible'],
	[`a${u(0x200f)}b`, 'invisible'],
	[`a${u(0x2066)}b`, 'invisible'],
	[`a${u(0x7f)}b`, 'invisible'],
	[`a${u(0x85)}b`, 'invisible'],
	[`a${u(0xfeff)}b`, 'invisible'],
	[`a${u(0xad)}b`, 'invisible'],
	[`a${u(0x2028)}b`, 'invisible'],
	[`a${u(0x34f)}b`, 'invisible'],
	[`a${u(0xfffe)}b`, 'invisible'],
	[`a${u(0xfff9)}b`, 'invisible'],
	[`ok${u(0xe0100, 0xe0101, 0xe0102)}`, 'invisible'],
	[`a${u(0xe0041)}b`, 'invisible'],
	// Text in tag characters dressed as a flag: only the flags of emoji keyboards pass.
	[
		`Plan ${u(0x1f3f4)}${u(0xe0069, 0xe0067, 0xe006e, 0xe006f, 0xe0072, 0xe0065, 0xe007f)}`,
		'invisible'
	],
	[`Plan ${u(0x1f3f4)}${u(0xe0067, 0xe0062, 0xe0078, 0xe0078, 0xe0078, 0xe007f)}`, 'invisible'],
	[`a${u(0xfe0f)}b`, 'invisible'],
	[`${u(0x1f600, 0xfe0f, 0xfe0f)}`, 'invisible'],
	[`a${ZWJ}b`, 'invisible'],
	[`${u(0x1f600)}${ZWJ}${ZWNJ}${u(0x1f600)}`, 'invisible'],
	[u(0x3164), 'invisible'],
	[u(0x2800, 0x2800), 'invisible']
];

async function refusal(run: () => unknown): Promise<{ code: string; reason?: string }> {
	try {
		await run();
	} catch (err) {
		if (err instanceof NoteError) return { code: err.code, reason: err.reason };
		throw err;
	}
	throw new Error('expected a refusal');
}

/**
 * What the server gets as the route parameter for an address, as a browser and SvelteKit read
 * it: the URL parser's normalisation, then SvelteKit's `decode_pathname` (everything but
 * `%25`) and `decodeURIComponent` of the rest parameter. Null when the address leaves the
 * route, or when SvelteKit would take it as one of its own data or route requests. The
 * end-to-end test checks the same round trip in a browser.
 */
function routeParam(href: string, route: '/notes/' | '/folder/'): string | null {
	const pathname = new URL(href, 'https://caderno.test').pathname;
	if (!pathname.startsWith(route)) return null;
	if (/(__data\.json|__route\.js)$/.test(pathname)) return null;
	const decoded = pathname.split('%25').map(decodeURI).join('%25');
	return decodeURIComponent(decoded.slice(route.length));
}

const agent = (userId: string): Scope => ({
	userId,
	connectionId: null,
	canWrite: true,
	folderPaths: null,
	agent: true
});

/** Stores a note of each name in the top-level folder `box`, all in one insert. */
async function storeIn(box: string, ownerId: string, names: string[]) {
	await db.insert(folder).values({ ownerId, path: box });
	await db
		.insert(note)
		.values(names.map((n) => ({ ownerId, path: `${box}/${n}.md`, content: `text of ${n}\n` })));
}

describe('the rules of a name', () => {
	it('keeps every accepted name exactly, with .md added', () => {
		for (const name of [...KEPT, ...KEPT_UNLINKABLE]) {
			expect(normalizeNotePath(name)).toBe(`${name}.md`);
			expect(() => assertNewPath(`${name}.md`, 'note')).not.toThrow();
			expect(() => assertNewPath(name, 'folder')).not.toThrow();
		}
	});

	it('normalises spaces at the ends, Unicode, the extension and backslashes', () => {
		expect(normalizeNotePath('  lead and trail  ')).toBe('lead and trail.md');
		expect(normalizeNotePath(' A / B ')).toBe('A/B.md');
		expect(normalizeNotePath(CAFE_NFD)).toBe('café.md');
		// NFC writes compatibility singletons as their usual letter: the Kelvin sign as K.
		expect(normalizeNotePath(`${u(0x212a)}elvin`)).toBe('Kelvin.md');
		expect(normalizeNotePath('Plan.MD')).toBe('Plan.md');
		expect(normalizeNotePath('Plan.Md')).toBe('Plan.md');
		expect(normalizeNotePath('a\\b')).toBe('a/b.md');
	});

	it('refuses the names that break paths or links, everywhere', async () => {
		for (const name of REFUSED) {
			expect(await refusal(() => normalizeNotePath(name))).toMatchObject({ code: 'invalid_path' });
		}
	});

	it('refuses new names that start with a dot or hide text, with the reason', async () => {
		for (const [name, reason] of REFUSED_NEW) {
			const path = normalizeNotePath(name);
			expect(await refusal(() => assertNewPath(path, 'note'))).toEqual({
				code: 'invalid_path',
				reason
			});
			expect(await refusal(() => assertNewPath(`x/${name}/y.md`, 'note'))).toEqual({
				code: 'invalid_path',
				reason
			});
		}
	});

	it('checks only the folders that do not exist yet, and always the name itself', async () => {
		const existing = new Set(['.archive', `.archive/a${u(0x200b)}b`]);
		expect(() => assertNewPath(`.archive/a${u(0x200b)}b/new.md`, 'note', existing)).not.toThrow();
		expect(await refusal(() => assertNewPath('.archive/.new.md', 'note', existing))).toEqual({
			code: 'invalid_path',
			reason: 'dot_name'
		});
		expect(await refusal(() => assertNewPath('.archive/.sub', 'folder', existing))).toEqual({
			code: 'invalid_path',
			reason: 'dot_name'
		});
	});

	it('caps a new path at 512 characters, without .md, and lets a longer stored path open', async () => {
		const tooLong = { code: 'invalid_path', reason: 'too_long' };
		expect(() => assertNewPath(`${'a'.repeat(512)}.md`, 'note')).not.toThrow();
		expect(() => assertNewPath('a'.repeat(512), 'folder')).not.toThrow();
		expect(() => assertNewPath(`${'🎉'.repeat(512)}.md`, 'note')).not.toThrow();
		expect(await refusal(() => assertNewPath(`${'a'.repeat(513)}.md`, 'note'))).toEqual(tooLong);
		expect(await refusal(() => assertNewPath(`${'a'.repeat(510)}.md`, 'folder'))).toEqual(tooLong);
		expect(await refusal(() => assertNewPath(`${'🎉'.repeat(513)}.md`, 'note'))).toEqual(tooLong);
		expect(normalizeNotePath('a'.repeat(600))).toBe(`${'a'.repeat(600)}.md`);
	});
});

describe('the address of a note', () => {
	it('brings every name and folder back as the same path', () => {
		for (const name of [...KEPT, ...KEPT_UNLINKABLE]) {
			for (const path of [`${name}.md`, `${name}/${name}.md`]) {
				expect(routeParam(noteHref(path), '/notes/')).toBe(path);
			}
			expect(routeParam(folderHref(name), '/folder/')).toBe(name);
			expect(routeParam(folderHref(`x/${name}`), '/folder/')).toBe(`x/${name}`);
		}
	});

	it('encodes the underscores of a folder named like a SvelteKit request', () => {
		expect(encodeNotePath('a/__data.json')).toBe('a/%5F%5Fdata.json');
		expect(encodeNotePath('index.html__route.js')).toBe('index.html%5F%5Froute.js');
		expect(encodeNotePath('my_notes/__init__')).toBe('my_notes/__init__');
	});

	it('never leaves the route for dot segments, and decodes an encoded slash only once', () => {
		expect(routeParam('/notes/%2e%2e/secret.md', '/notes/')).toBeNull();
		expect(routeParam('/notes/a/%2E%2E/%2e%2e/x.md', '/notes/')).toBeNull();
		// A typed %2F is a folder separator, the same note as with "/"; %252F is the name "%2F".
		expect(routeParam('/notes/a%2Fb.md', '/notes/')).toBe('a/b.md');
		expect(routeParam('/notes/a%252Fb.md', '/notes/')).toBe('a%2Fb.md');
		expect(routeParam('/notes/%252e%252e.md', '/notes/')).toBe('%2e%2e.md');
	});

	it('is the same in emails and in the single-note download name', () => {
		const url = new URL(noteUrl('Q&A/what? 100% +1.md'));
		expect(url.search).toBe('');
		expect(routeParam(url.pathname, '/notes/')).toBe('Q&A/what? 100% +1.md');
		expect(attachmentName("it's (1) *.md")).toBe(
			"attachment; filename*=UTF-8''it%27s%20%281%29%20%2A.md"
		);
	});
});

describe('every operation on the site, for every accepted name', () => {
	let me: string;
	beforeEach(async () => {
		me = await createUser('Ana');
	});

	/** The note page's load, opened by the address the site links to. */
	async function open(path: string) {
		const param = routeParam(noteHref(path), '/notes/');
		const event = {
			params: { path: param },
			locals: { user: { id: me } },
			cookies: { get: () => undefined },
			depends: () => {}
		};
		return (await loadNote(event as never)) as { note: { path: string; title: string } };
	}

	/** "New note" on the site: the form post, then the address it redirects to. */
	async function createOnSite(name: string, folderPath = ''): Promise<string> {
		const [folderId = ''] = await folderIdsByPath(me, [folderPath]);
		const request = new Request('http://localhost/notes?/createNote', {
			method: 'POST',
			body: new URLSearchParams({ name, folder: folderPath, folderId })
		});
		try {
			await listActions.createNote({
				request,
				locals: { user: { id: me } },
				url: new URL(request.url)
			} as never);
		} catch (err) {
			if (isRedirect(err)) return err.location;
			throw err;
		}
		throw new Error('expected a redirect');
	}

	// Each write waits for a commit, and a write of content for two. One test of every operation
	// waits for some 375 commits, so the operations are checked in three.

	it('creates, opens, lists and searches', async () => {
		const site = siteScope(me);
		await ws.createFolder(site, 'Box');
		for (const name of [...KEPT, ...KEPT_UNLINKABLE]) {
			const location = await createOnSite(name, 'Box');
			const path = `Box/${name}.md`;
			expect(routeParam(location.replace(/\?edit=1$/, ''), '/notes/')).toBe(path);
			// No heading: the title is the name, shown as it is.
			await ws.writeNote(site, path, `text of ${name}\n`);
			const page = await open(path);
			expect(page.note.path).toBe(path);
			expect(page.note.title).toBe(name);
			expect((await ws.listNotes(site, { name })).map((n) => n.path)).toContain(path);
			expect((await ws.searchNotes(site, name, 100)).map((h) => h.path)).toContain(path);
		}
	});

	it('exports and imports', async () => {
		const names = [...KEPT, ...KEPT_UNLINKABLE];
		await storeIn('Box', me, names);
		await db.insert(note).values({ ownerId: me, path: 'Index.md', content: 'index' });
		const zip = await exportNotebook(me, 'notebook');
		expect(Object.keys(unzipSync(zip)).sort()).toEqual(
			['Index.md', ...names.map((n) => `Box/${n}.md`)].map((p) => `notebook/${p}`).sort()
		);
		const other = await createUser('Rui');
		const imported = await importZip(other, zip, { overwrite: false });
		expect(imported).toMatchObject({ created: names.length + 1, ignored: [], tooLarge: [] });
		const theirs = (await ws.listNotes(siteScope(other), { limit: 500 })).map((n) => n.path);
		expect(theirs.sort()).toEqual(['Index.md', ...names.map((n) => `Box/${n}.md`)].sort());
	});

	it('links, renames, moves and deletes', async () => {
		const site = siteScope(me);
		const linkable = KEPT;
		await storeIn('Box', me, [...KEPT, ...KEPT_UNLINKABLE]);
		// One link per list item: two `~` in one paragraph read as strikethrough, a markdown limit.
		const links = linkable.map((n) => `- [[${n}]]\n- [[Box/${n}]]`).join('\n');
		await ws.writeNote(site, 'Index.md', links);
		// Another person has the same notes and links: no operation here reaches them.
		const other = siteScope(await createUser('Rui'));
		await storeIn('Box', other.userId, linkable);
		await ws.writeNote(other, 'Index.md', links);
		const meta = await ws.getNoteMetadata(site, 'Index.md');
		expect(meta.links.unresolved).toEqual([]);
		expect(new Set(meta.links.resolved)).toEqual(new Set(linkable.map((n) => `Box/${n}.md`)));
		for (const name of linkable) {
			const back = await ws.getNoteMetadata(site, `Box/${name}.md`);
			expect(back.backlinks).toEqual(['Index.md']);
		}

		for (const name of linkable) {
			const moved = await ws.moveNote(site, `Box/${name}.md`, `Moved/${name} 2.md`);
			expect(moved.updatedLinks).toEqual(['Index.md']);
			expect((await open(`Moved/${name} 2.md`)).note.path).toBe(`Moved/${name} 2.md`);
		}
		const after = await ws.getNoteMetadata(site, 'Index.md');
		expect(after.links.unresolved).toEqual([]);
		expect(new Set(after.links.resolved)).toEqual(new Set(linkable.map((n) => `Moved/${n} 2.md`)));

		for (const name of linkable) {
			expect(await ws.deleteNote(site, `Moved/${name} 2.md`)).toEqual({
				path: `Moved/${name} 2.md`
			});
			await expect(open(`Moved/${name} 2.md`)).rejects.toMatchObject({ status: 404 });
		}
		expect((await ws.readNote(other, 'Index.md')).content).toBe(links);
		expect(await ws.listNotes(other, { limit: 500 })).toHaveLength(linkable.length + 1);
	});

	it('creates folders with every accepted name, and opens them by address', async () => {
		const site = siteScope(me);
		for (const name of KEPT) {
			expect(await ws.createFolder(site, `F/${name}`)).toEqual({ path: `F/${name}` });
			expect(routeParam(folderHref(`F/${name}`), '/folder/')).toBe(`F/${name}`);
			await ws.writeNote(site, `F/${name}/inside.md`, 'x');
			expect((await ws.readNote(site, `F/${name}/inside.md`)).content).toBe('x');
		}
	});

	it('renames folders with every accepted name, and their notes go along', async () => {
		const site = siteScope(me);
		const paths = ['F', ...KEPT.map((n) => `F/${n}`)];
		await db.insert(folder).values(paths.map((path) => ({ ownerId: me, path })));
		await db
			.insert(note)
			.values(KEPT.map((n) => ({ ownerId: me, path: `F/${n}/inside.md`, content: 'x' })));
		for (const name of KEPT) {
			const renamed = await ws.renameFolder(site, `F/${name}`, `G/${name}`);
			expect(renamed.to).toBe(`G/${name}`);
			expect(routeParam(folderHref(`G/${name}`), '/folder/')).toBe(`G/${name}`);
			expect((await ws.readNote(site, `G/${name}/inside.md`)).content).toBe('x');
		}
	});

	it('takes the turn of a note that links the moved one in another Unicode form', async () => {
		const site = siteScope(me);
		await ws.writeNote(site, 'café.md', 'x');
		// Stored links are as written: this one is NFD, the moved note's path is NFC.
		await db.insert(note).values({
			ownerId: me,
			path: 'Index.md',
			content: `see [[${CAFE_NFD}]]`,
			links: [CAFE_NFD],
			metaPending: false
		});
		const transaction = vi.spyOn(db, 'transaction');
		try {
			const moved = await ws.moveNote(site, 'café.md', 'Moved/bar.md');
			expect(moved.updatedLinks).toEqual(['Index.md']);
			// One transaction: the rewrite ran in the turn the keys named, with no second try.
			expect(transaction).toHaveBeenCalledTimes(1);
		} finally {
			transaction.mockRestore();
		}
		expect((await ws.readNote(site, 'Index.md')).content).toBe('see [[Moved/bar]]');
	});

	it('normalises what it must and refuses the rest with a message the dialog shows', async () => {
		const site = siteScope(me);
		expect(await createOnSite('  lead and trail  ')).toContain(encodeNotePath('lead and trail.md'));
		expect(await createOnSite('Plan.MD')).toContain('Plan.md');
		const nfd = await createOnSite(CAFE_NFD);
		expect(routeParam(nfd.replace(/\?edit=1$/, ''), '/notes/')).toBe('café.md');
		expect((await ws.readNote(site, CAFE_NFD)).path).toBe('café.md');
		await expect(ws.writeNote(site, 'café', 'x', { expectedVersion: 0 })).rejects.toMatchObject({
			code: 'conflict'
		});

		expect(() => childPath('', 'a/b')).toThrow(NoteError);
		expect(() => childPath('', 'a\\b')).toThrow(NoteError);
		for (const [name, reason] of REFUSED_NEW) {
			const err: unknown = await ws
				.writeNote(site, name, '', { expectedVersion: 0 })
				.catch((e: unknown) => e);
			const shown = actionError(err, false);
			expect(shown).toEqual({ code: reason });
			expect(noteActionMessage(shown!, 'note')).not.toBe(
				noteActionMessage({ code: 'error' }, 'note')
			);
			expect(await refusal(() => ws.createFolder(site, name))).toMatchObject({ reason });
		}
		// A leading @ names a shared folder: an own name with it answers as a missing folder.
		for (const name of REFUSED.filter((n) => !n.startsWith('@'))) {
			const err: unknown = await ws
				.writeNote(site, name, '', { expectedVersion: 0 })
				.catch((e: unknown) => e);
			expect(actionError(err, false)).toEqual({ code: 'name' });
		}
	});

	it('keeps two names that differ only in case apart, each at its own address', async () => {
		const site = siteScope(me);
		await ws.writeNote(site, 'Plan.md', 'upper');
		await ws.writeNote(site, 'plan.md', 'lower');
		expect((await open('Plan.md')).note.path).toBe('Plan.md');
		expect((await open('plan.md')).note.path).toBe('plan.md');
		// A link ignores case (decision 0115): every spelling opens the same one of the two.
		const links = await ws.resolveLinks(site, 'x.md', ['Plan', 'plan', 'PLAN']);
		const opened = new Set(links.values());
		expect(opened.size).toBe(1);
		expect(['Plan.md', 'plan.md']).toContain([...opened][0]);
	});

	it('reaches a note in very deep folders, and a path at the limit', async () => {
		const site = siteScope(me);
		const deep = `${Array.from({ length: 100 }, (_, i) => `d${i}`).join('/')}/leaf`;
		expect((await ws.writeNote(site, deep, 'deep')).path).toBe(`${deep}.md`);
		expect((await open(`${deep}.md`)).note.path).toBe(`${deep}.md`);
		expect((await ws.listFolders(site)).filter((f) => f.path.startsWith('d0'))).toHaveLength(100);
		const long = `${'x'.repeat(100)}/${'🎉'.repeat(411)}`;
		expect((await ws.writeNote(site, long, 'long')).path).toBe(`${long}.md`);
		expect((await open(`${long}.md`)).note.path).toBe(`${long}.md`);
		expect(await refusal(() => ws.writeNote(site, `${long}x`, 'x'))).toMatchObject({
			reason: 'too_long'
		});
	});

	it('still opens, writes in, moves and deletes paths stored before the rules', async () => {
		const site = siteScope(me);
		const zw = `a${u(0x200b)}b`;
		await db.insert(folder).values([{ ownerId: me, path: '.archive' }]);
		const legacy = ['.hidden.md', `${zw}.md`, '.archive/x.md', `${'l'.repeat(520)}.md`];
		for (const path of legacy) {
			await db.insert(note).values({ ownerId: me, path, content: 'old' });
			expect((await open(path)).note.path).toBe(path);
			expect((await ws.readNote(site, path)).content).toBe('old');
		}
		// Inside a stored folder whose name the rules refuse, new notes and renames still work.
		expect((await ws.writeNote(site, '.archive/new', 'n')).path).toBe('.archive/new.md');
		expect((await ws.moveNote(site, '.archive/x.md', '.archive/y.md')).to).toBe('.archive/y.md');
		expect(await refusal(() => ws.moveNote(site, '.archive/y.md', '.archive/.z.md'))).toEqual({
			code: 'invalid_path',
			reason: 'dot_name'
		});
		await ws.moveNote(site, `${zw}.md`, 'ab.md');
		expect(await refusal(() => ws.moveNote(site, '.hidden.md', '.still-hidden.md'))).toMatchObject({
			reason: 'dot_name'
		});
		expect(await ws.deleteNote(site, '.hidden.md')).toEqual({ path: '.hidden.md' });
		expect(await ws.deleteNote(site, `${'l'.repeat(520)}.md`)).toMatchObject({ path: legacy[3] });
	});
});

describe('the import, for names the rules change or refuse', () => {
	it('lists the hidden markdown files it leaves out, and normalises names', async () => {
		const me = await createUser('Ana');
		const zip = zipSync({
			'vault/.trash/old.md': strToU8('x'),
			'vault/.plan.md': strToU8('x'),
			'vault/.obsidian/app.json': strToU8('{}'),
			'vault/._Plan.md': strToU8('mac'),
			'__MACOSX/vault/._x.md': strToU8('mac'),
			[`vault/${CAFE_NFD}.md`]: strToU8('nfd'),
			'vault/Upper.MD': strToU8('ext'),
			[`vault/a${u(0x200b)}b.md`]: strToU8('zw')
		});
		expect(await importZip(me, zip, { overwrite: false })).toEqual({
			created: 2,
			updated: 0,
			skipped: 0,
			ignored: ['.plan.md', '.trash/old.md', `a${u(0x200b)}b.md`],
			tooLarge: []
		});
		const paths = (await ws.listNotes(siteScope(me))).map((n) => n.path).sort();
		expect(paths).toEqual(['Upper.md', 'café.md']);
	});

	it('still drops the folder that wraps every visible file, beside a hidden one', async () => {
		const me = await createUser('Ana');
		const zip = zipSync({ 'vault/a.md': strToU8('a'), '.hidden.md': strToU8('h') });
		expect(await importZip(me, zip, { overwrite: false })).toMatchObject({
			created: 1,
			ignored: ['.hidden.md']
		});
		expect((await ws.listNotes(siteScope(me))).map((n) => n.path)).toEqual(['a.md']);
	});
});

describe('the connector tools, for every accepted name', () => {
	type Call = (
		name: string,
		args: object
	) => Promise<{ text: string; structured: Record<string, unknown> | undefined; isError: boolean }>;

	async function withClient(scope: Scope, fn: (call: Call) => Promise<void>) {
		const server = buildMcpServer(scope, []);
		const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
		await server.connect(serverSide);
		const client = new Client({ name: 'names-test', version: '1.0.0' });
		await client.connect(clientSide);
		try {
			await fn(async (name, args) => {
				const r = await client.callTool({ name, arguments: args as Record<string, unknown> });
				const [first] = r.content as { type: string; text: string }[];
				return {
					text: first.text,
					structured: r.structuredContent as Record<string, unknown> | undefined,
					isError: r.isError === true
				};
			});
		} finally {
			await client.close();
			await server.close();
		}
	}

	// In three tests, as on the site: each one waits for some 100 commits.

	it('writes, reads and describes each note by its name', async () => {
		const me = await createUser('Ana');
		await withClient(agent(me), async (call) => {
			for (const name of [...KEPT, ...KEPT_UNLINKABLE]) {
				const path = `MCP/${name}.md`;
				const written = await call('write_note', { path: `MCP/${name}`, content: `# ${name}` });
				expect(written.isError).toBe(false);
				expect(written.structured).toMatchObject({ path, created: true });
				expect((await call('read_note', { path })).structured).toMatchObject({ path });
				const meta = await call('get_note_metadata', { path });
				expect((meta.structured?.result as { path: string }).path).toBe(path);
			}
		});
	});

	it('edits and finds each note by its name', async () => {
		const me = await createUser('Ana');
		const names = [...KEPT, ...KEPT_UNLINKABLE];
		await storeIn('MCP', me, names);
		await withClient(agent(me), async (call) => {
			for (const name of names) {
				const path = `MCP/${name}.md`;
				expect((await call('edit_note', { path, content: 'more' })).structured).toMatchObject({
					path
				});
				const listed = (await call('list_notes', { name })).structured?.notes as {
					path: string;
				}[];
				expect(listed.map((n) => n.path)).toContain(path);
				const hits = (await call('search_notes', { query: name, limit: 100 })).structured?.hits as {
					path: string;
				}[];
				expect(hits.map((h) => h.path)).toContain(path);
			}
		});
	});

	it('moves and deletes each note by its name', async () => {
		const me = await createUser('Ana');
		const names = [...KEPT, ...KEPT_UNLINKABLE];
		await storeIn('MCP', me, names);
		await withClient(agent(me), async (call) => {
			for (const name of names) {
				const path = `MCP/${name}.md`;
				const moved = await call('move_note', { from: path, to: `Done/${name}` });
				expect(moved.structured).toMatchObject({ from: path, to: `Done/${name}.md` });
				const deleted = await call('delete_note', { path: `Done/${name}.md` });
				expect(deleted.structured).toMatchObject({ path: `Done/${name}.md` });
			}
		});
	});

	it('answers a move into a folder it cannot see as missing, whatever the name', async () => {
		const me = await createUser('Ana');
		await ws.writeNote(siteScope(me), 'Notes/a.md', 'a');
		await db.insert(folder).values([
			{ ownerId: me, path: 'Priv', isPrivate: true },
			{ ownerId: me, path: 'Priv/.exists' }
		]);
		for (const to of ['Priv/.exists/x.md', 'Priv/.absent/x.md', 'Priv/ok.md']) {
			expect(await refusal(() => ws.moveNote(agent(me), 'Notes/a.md', to))).toMatchObject({
				code: 'not_found'
			});
		}
	});

	it('takes NFD and upper-case extensions to the same note, and refuses with a clear error', async () => {
		const me = await createUser('Ana');
		await withClient(agent(me), async (call) => {
			await call('write_note', { path: 'café.md', content: 'nfc' });
			const read = await call('read_note', { path: `${CAFE_NFD}.MD` });
			expect(read.structured).toMatchObject({ path: 'café.md' });
			const dot = await call('write_note', { path: '.secret', content: 'x' });
			expect(dot.isError).toBe(true);
			expect(dot.text).toContain('cannot start with a dot');
			const hidden = await call('write_note', { path: `a${u(0x202e)}b`, content: 'x' });
			expect(hidden.isError).toBe(true);
			expect(hidden.text).toContain('invisible');
			expect((await call('read_note', { path: '../x' })).isError).toBe(true);
		});
	});
});

describe('the migration of paths stored before the rules', () => {
	const migration = readFileSync('drizzle/0025_note_paths_nfc.sql', 'utf8');
	const pathsOf = async (ownerId: string) => ({
		folders: (await db.select({ p: folder.path }).from(folder).where(eq(folder.ownerId, ownerId)))
			.map((r) => r.p)
			.sort(),
		notes: (await db.select({ p: note.path }).from(note).where(eq(note.ownerId, ownerId)))
			.map((r) => r.p)
			.sort()
	});

	it('stores paths in NFC with .md in lower case, keeping twins apart and marks in place', async () => {
		const plain = await createUser('Ana');
		await db.insert(folder).values([
			{ ownerId: plain, path: CAFE_NFD_UPPER },
			{ ownerId: plain, path: `${CAFE_NFD_UPPER}/Sub` }
		]);
		await db.insert(note).values([
			{ ownerId: plain, path: `${CAFE_NFD_UPPER}/Sub/x.md`, content: 'x' },
			{ ownerId: plain, path: 'Plan.MD', content: 'p' }
		]);

		const twins = await createUser('Rui');
		await db.insert(folder).values([
			{ ownerId: twins, path: 'Café' },
			{ ownerId: twins, path: CAFE_NFD_UPPER, isPrivate: true }
		]);
		await db.insert(note).values([
			{ ownerId: twins, path: 'Café/a.md', content: 'nfc' },
			{ ownerId: twins, path: `${CAFE_NFD_UPPER}/a.md`, content: 'nfd' },
			{ ownerId: twins, path: 'Plan.md', content: 'lower' },
			{ ownerId: twins, path: 'Plan.MD', content: 'upper' }
		]);

		await db.execute(sql.raw(migration));
		expect(await pathsOf(plain)).toEqual({
			folders: ['Café', 'Café/Sub'],
			notes: ['Café/Sub/x.md', 'Plan.md']
		});
		const after = await pathsOf(twins);
		expect(after).toEqual({
			folders: ['Café', 'Café (2)'],
			notes: ['Café (2)/a.md', 'Café/a.md', 'Plan (2).md', 'Plan.md']
		});
		const [moved] = await db
			.select()
			.from(folder)
			.where(and(eq(folder.ownerId, twins), eq(folder.path, 'Café (2)')));
		expect(moved).toMatchObject({ isPrivate: true });
		expect((await ws.readNote(siteScope(twins), 'Café (2)/a.md')).content).toBe('nfd');
		expect((await ws.readNote(siteScope(twins), `${CAFE_NFD_UPPER}/a`)).content).toBe('nfc');

		await db.execute(sql.raw(migration));
		expect(await pathsOf(twins)).toEqual(after);
	});

	it('logs the numbers of paths it changed and renamed, and no path, owner or id', async () => {
		await db.execute(sql.raw(migration));
		const twins = await createUser('Rui');
		await db.insert(folder).values([
			{ ownerId: twins, path: 'Café' },
			{ ownerId: twins, path: CAFE_NFD_UPPER }
		]);
		await db.insert(note).values([
			{ ownerId: twins, path: 'Café/a.md', content: 'nfc' },
			{ ownerId: twins, path: `${CAFE_NFD_UPPER}/a.md`, content: 'nfd' },
			{ ownerId: twins, path: 'Plan.md', content: 'lower' },
			{ ownerId: twins, path: 'Plan.MD', content: 'upper' }
		]);
		const dir = await mkdtemp(path.join(os.tmpdir(), 'note-paths-'));
		const config = { migrationsFolder: dir, migrationsTable: 'note_paths_probe_migrations' };
		const info = vi.spyOn(logger, 'info').mockImplementation(() => {});
		try {
			await mkdir(path.join(dir, 'meta'));
			await writeFile(
				path.join(dir, 'meta', '_journal.json'),
				JSON.stringify({
					version: '7',
					dialect: 'postgresql',
					entries: [
						{ idx: 0, version: '7', when: Date.now(), tag: '0000_paths', breakpoints: true }
					]
				})
			);
			await writeFile(path.join(dir, '0000_paths.sql'), migration);
			await runMigrations(config);
			const lines = info.mock.calls.map((call) => call.map(String).join(' '));
			expect(lines).toEqual([
				'caderno-migration: note and folder paths: 3 changed, 2 renamed to a free name'
			]);
			for (const secret of ['Café', 'Plan', twins, 'nfd'])
				expect(lines.join()).not.toContain(secret);

			// Nothing left to change: the second run is silent.
			info.mockClear();
			await db.execute(sql.raw(`drop table drizzle."${config.migrationsTable}"`));
			await runMigrations(config);
			expect(info).not.toHaveBeenCalled();
		} finally {
			info.mockRestore();
			await db.execute(sql.raw(`drop table if exists drizzle."${config.migrationsTable}"`));
			await rm(dir, { recursive: true, force: true });
		}
	});

	it('never moves a note into another folder, with or without folder rows', async () => {
		// A live note whose folder row is missing, next to a folder in the other form.
		const orphan = await createUser('Ana');
		await db.insert(folder).values([{ ownerId: orphan, path: CAFE_NFD_UPPER }]);
		await db.insert(note).values([
			{ ownerId: orphan, path: `${CAFE_NFD_UPPER}/x.md`, content: 'nfd' },
			{ ownerId: orphan, path: 'Café/x.md', content: 'nfc' }
		]);
		// Notes in the recycle bin of a deleted folder, next to a live folder in the other form.
		const binned = await createUser('Rui');
		await db.insert(folder).values([{ ownerId: binned, path: 'Café' }]);
		await db.insert(note).values([
			{ ownerId: binned, path: 'Café/live.md', content: 'live' },
			{ ownerId: binned, path: `${CAFE_NFD_UPPER}/s1.md`, content: 's', deletedAt: new Date() },
			{
				ownerId: binned,
				path: `${CAFE_NFD_UPPER}/Sub/s2.md`,
				content: 's',
				deletedAt: new Date()
			}
		]);

		// A folder row whose parent row is missing, next to a private folder in the other form.
		const parentless = await createUser('Eva');
		await db.insert(folder).values([
			{ ownerId: parentless, path: 'Café', isPrivate: true },
			{ ownerId: parentless, path: `${CAFE_NFD_UPPER}/Sub` }
		]);
		await db
			.insert(note)
			.values([{ ownerId: parentless, path: `${CAFE_NFD_UPPER}/Sub/n.md`, content: 'n' }]);

		await db.execute(sql.raw(migration));
		expect(await pathsOf(parentless)).toEqual({
			folders: ['Café', 'Café (2)/Sub'],
			notes: ['Café (2)/Sub/n.md']
		});
		expect(await pathsOf(orphan)).toEqual({
			folders: ['Café (2)'],
			notes: ['Café (2)/x.md', 'Café/x.md']
		});
		expect(await pathsOf(binned)).toEqual({
			folders: ['Café'],
			notes: ['Café (2)/Sub/s2.md', 'Café (2)/s1.md', 'Café/live.md']
		});
	});
});

describe('a shared folder, for every accepted name', () => {
	it('lets the recipient create, open, link and move notes of any accepted name', async () => {
		const owner = await createUser('Ana');
		const friend = await createUser('Rui');
		await ws.createFolder(siteScope(owner), 'Shared');
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, friend));
		const [folderId] = await folderIdsByPath(owner, ['Shared']);
		await shareAccepted({ ownerId: owner, folderId, email, access: 'write' });
		const site = siteScope(friend);
		for (const name of KEPT) {
			const path = `@Shared/${name}.md`;
			expect((await ws.writeNote(site, `@Shared/${name}`, name)).path).toBe(path);
			expect(routeParam(noteHref(path), '/notes/')).toBe(path);
			expect((await ws.readNote(site, path)).content).toBe(name);
			expect((await ws.readNote(siteScope(owner), `Shared/${name}.md`)).content).toBe(name);
		}
		await ws.writeNote(site, '@Shared/Index.md', KEPT.map((n) => `- [[${n}]]`).join('\n'));
		const meta = await ws.getNoteMetadata(site, '@Shared/Index.md');
		expect(meta.links.unresolved).toEqual([]);
		expect(meta.links.resolved).toHaveLength(KEPT.length);
		for (const name of KEPT) {
			const moved = await ws.moveNote(site, `@Shared/${name}.md`, `@Shared/Sub/${name}.md`);
			expect(moved.to).toBe(`@Shared/Sub/${name}.md`);
		}
		// A note path counts its cap without `.md` inside a share too, whichever way it is written.
		const long = `@Shared/${'s'.repeat(505)}`;
		expect((await ws.writeNote(site, long, 'long')).path).toBe(`${long}.md`);
		expect((await ws.readNote(site, `${long}.md`)).content).toBe('long');
	});
});
