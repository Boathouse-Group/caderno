import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import * as engine from '#lib/server/emails/engine.ts';
import { MAX_EMBED_CHARS, renderNote } from '#lib/markdown/render.ts';
import { contextOptions } from '#lib/markdown/render-data.ts';
import { stringify } from 'devalue';
import { EMBED_READS_AT_ONCE, noteRenderInput } from './note-html';
import { siteScope, type Scope } from './scope';
import * as service from './service';
import * as ws from './workspace';

let owner: string;
let friend: string;

/** The note page's render input for this scope, as HTML: the renderer the browser runs. */
async function readerHtml(scope: Scope, note: { id: string; path: string; content: string }) {
	const { render } = await noteRenderInput(scope, note, [], { missingLabel: 'No note' });
	if (!render) throw new Error('no render input');
	return { html: renderNote(note.content, { ...contextOptions(render.context), ...render.words }) };
}

/** The note as the reader page renders it for this scope. */
async function shown(scope: Scope, path: string): Promise<string> {
	const note = await ws.readNote(scope, path);
	return (await readerHtml(scope, note)).html;
}

beforeEach(async () => {
	// A write counts the owner's notes in the background: no query of it lands in a page's.
	vi.spyOn(engine, 'afterNoteCreated').mockResolvedValue();
	owner = await createUser('Ana');
	friend = await createUser('Rui');
	const site = siteScope(owner);
	await service.writeNote(
		site,
		'Projetos/Plano.md',
		'Plano\n\n![[Menu]]\n\n![[Projetos/Diário/hoje]]\n\n![[Pessoal/x]]\n\n[menu](Menu.md) [fora](../Pessoal/x.md)'
	);
	await service.writeNote(site, 'Projetos/Menu.md', '## Pratos\n\nBacalhau\n\n![[Plano]]');
	await service.writeNote(site, 'Projetos/Diário/hoje.md', 'secreto');
	await service.writeNote(site, 'Pessoal/x.md', 'pessoal');
	await service.setFolderFlags(owner, 'Projetos/Diário', { isPrivate: true });
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('note embeds on the site', () => {
	it('show the notes the owner can open, and stop at a loop', async () => {
		const html = await shown(siteScope(owner), 'Projetos/Plano.md');
		expect(html).toContain('Bacalhau');
		expect(html).toContain('secreto');
		expect(html).toContain('pessoal');
		// Menu embeds Plano back: a link, not the note again.
		expect(html.match(/class="note-embed"/g)).toHaveLength(3);
		expect(html).toContain('class="wikilink">Plano</a>');
		expect(html).toContain('<a href="/notes/Projetos/Menu.md">menu</a>');
		expect(html).toContain('<a href="/notes/Pessoal/x.md">fora</a>');
	});

	it('treat a note the reader cannot open as missing, in a shared folder', async () => {
		const email = (await db.select({ e: user.email }).from(user).where(eq(user.id, friend)))[0].e;
		const [folderId] = await service.folderIdsByPath(owner, ['Projetos']);
		await shareAccepted({ ownerId: owner, folderId, email, access: 'read' });

		const html = await shown(siteScope(friend), '@Projetos/Plano.md');
		expect(html).toContain('Bacalhau');
		expect(html).not.toContain('secreto');
		expect(html).not.toContain('pessoal');
		expect(html).toContain(
			'<span class="wikilink-missing" title="No note">Projetos/Diário/hoje</span>'
		);
		expect(html).toContain('<span class="wikilink-missing" title="No note">Pessoal/x</span>');
		expect(html).toContain('<span class="wikilink-missing" title="No note">fora</span>');
		expect(html).toMatch(/<a href="\/notes\/(@|%40)Projetos\/Menu\.md">menu<\/a>/);
	});

	it('read a note once, however often it is embedded', async () => {
		const site = siteScope(owner);
		await service.writeNote(
			site,
			'Projetos/Muitas.md',
			Array(8).fill('![[Pessoal/x]]').join('\n\n')
		);
		const read = vi.spyOn(ws, 'readNote');
		const html = await shown(site, 'Projetos/Muitas.md');
		expect(html.match(/class="note-embed"/g)).toHaveLength(8);
		const reads = read.mock.calls.map((call) => call[1]);
		expect(reads.filter((path) => path === 'Pessoal/x.md')).toHaveLength(1);
	});

	it('read the folder flags once per page and the embeds of one level 4 at a time', async () => {
		const site = siteScope(owner);
		const names = ['A', 'B', 'C', 'D', 'E'];
		for (const name of names)
			await service.writeNote(site, `Nível/${name}.md`, `${name} [[Plano]]`);
		await service.writeNote(
			site,
			'Nível/Todas.md',
			`${names.map((n) => `![[${n}]]`).join('\n\n')}\n\n![[Projetos/Diário/hoje]]`
		);
		const note = await ws.readNote(site, 'Nível/Todas.md');

		const queries = vi.spyOn(db.$client, 'unsafe');
		const originalRead = ws.readNote;
		const originalResolve = ws.resolveLinks;
		let running = 0;
		let most = 0;
		const counted = async <T>(run: () => Promise<T>): Promise<T> => {
			most = Math.max(most, ++running);
			try {
				return await run();
			} finally {
				running--;
			}
		};
		vi.spyOn(ws, 'readNote').mockImplementation((...args) => counted(() => originalRead(...args)));
		vi.spyOn(ws, 'resolveLinks').mockImplementation((...args) =>
			counted(() => originalResolve(...args))
		);
		const { html } = await readerHtml(site, note);

		expect(html.match(/class="note-embed"/g)).toHaveLength(6);
		expect(most).toBe(EMBED_READS_AT_ONCE);
		const sql = queries.mock.calls.map((call) => String(call[0]));
		expect(sql.filter((q) => /"is_private" or "folder"\."is_protected"/.test(q))).toHaveLength(1);
		// The flags, the reader's mounts (shares and team spaces), the host's links, and per
		// embedded note its read and, when it has links, their resolve.
		expect(sql).toHaveLength(1 + 2 + 1 + 6 + 5);
	});

	it('start the next read as soon as one of the 4 ends, and keep the order', async () => {
		const site = siteScope(owner);
		const names = ['A', 'B', 'C', 'D', 'E', 'F'];
		for (const name of names) await service.writeNote(site, `Lento/${name}.md`, `text ${name}`);
		await service.writeNote(site, 'Lento/Todas.md', names.map((n) => `![[${n}]]`).join('\n\n'));
		const note = await ws.readNote(site, 'Lento/Todas.md');

		const originalRead = ws.readNote;
		let startedFifth!: () => void;
		const fifth = new Promise<void>((resolve) => (startedFifth = resolve));
		let fifthStartedWhileFirstRan = false;
		vi.spyOn(ws, 'readNote').mockImplementation(async (scope, path, opts) => {
			if (path === 'Lento/E.md') startedFifth();
			if (path === 'Lento/A.md') {
				// With groups of 4 the fifth read waits for this one, so the timer ends the wait.
				fifthStartedWhileFirstRan = await Promise.race([
					fifth.then(() => true),
					new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 1500))
				]);
			}
			return originalRead(scope, path, opts);
		});
		const { html } = await readerHtml(site, note);

		expect(fifthStartedWhileFirstRan).toBe(true);
		const order = names.map((n) => html.indexOf(`text ${n}`));
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(order.every((i) => i > -1)).toBe(true);
	});

	it('keep an embed the reader cannot open hidden, beside the ones of its level', async () => {
		const email = (await db.select({ e: user.email }).from(user).where(eq(user.id, friend)))[0].e;
		const [folderId] = await service.folderIdsByPath(owner, ['Projetos']);
		await shareAccepted({ ownerId: owner, folderId, email, access: 'read' });
		const scope = siteScope(friend);
		const note = await ws.readNote(scope, '@Projetos/Plano.md');

		const queries = vi.spyOn(db.$client, 'unsafe');
		const { html } = await readerHtml(scope, note);

		expect(html).toContain('Bacalhau');
		expect(html).not.toContain('secreto');
		expect(html).not.toContain('pessoal');
		expect(html).toContain(
			'<span class="wikilink-missing" title="No note">Projetos/Diário/hoje</span>'
		);
		const sql = queries.mock.calls.map((call) => String(call[0]));
		expect(sql.filter((q) => /"is_private" or "folder"\."is_protected"/.test(q))).toHaveLength(1);
	});

	it('send the browser only the notes the reader can open', async () => {
		const email = (await db.select({ e: user.email }).from(user).where(eq(user.id, friend)))[0].e;
		const [folderId] = await service.folderIdsByPath(owner, ['Projetos']);
		await shareAccepted({ ownerId: owner, folderId, email, access: 'read' });
		const scope = siteScope(friend);
		const note = await ws.readNote(scope, '@Projetos/Plano.md');

		const { render } = await noteRenderInput(scope, note, [], { missingLabel: 'No note' });
		expect(render).not.toBeNull();
		const { notes } = render!.context;
		expect([...notes.keys()]).toEqual(['@Projetos/Plano.md', '@Projetos/Menu.md']);
		// A private note in the share and a note outside it: targets that open nothing.
		const links = notes.get('@Projetos/Plano.md')!.links;
		expect(links.get('Projetos/Diário/hoje')).toBeNull();
		expect(links.get('Pessoal/x')).toBeNull();
		const sent = stringify(render);
		expect(sent).not.toContain('secreto');
		expect(sent).not.toContain('pessoal');
		expect(sent).not.toContain('Diário/hoje.md');
		expect(sent).not.toContain('/notes/Pessoal');
	});

	it('stop embedding past the text budget, and leave that note as a link', async () => {
		const site = siteScope(owner);
		const big = 'word '.repeat(20_000);
		for (const name of ['A', 'B', 'C']) await service.writeNote(site, `Grandes/${name}.md`, big);
		await service.writeNote(site, 'Grandes/Todas.md', '![[A]]\n\n![[B]]\n\n![[C]]');
		const html = await shown(site, 'Grandes/Todas.md');
		const fits = Math.floor(MAX_EMBED_CHARS / big.length);
		expect(html.match(/class="note-embed"/g)).toHaveLength(fits);
		expect(html).toContain('<p><a href="/notes/Grandes/C.md" class="wikilink">C</a></p>');
	});
});
