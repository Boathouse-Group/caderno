import { and, eq } from 'drizzle-orm';
import { stringify } from 'devalue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { renderNote } from '#lib/markdown/render.ts';
import { contextOptions } from '#lib/markdown/render-data.ts';
import { db } from '#lib/server/db/index.ts';
import { note } from '#lib/server/db/schema.ts';
import * as engine from '#lib/server/emails/engine.ts';
import type { NoteRender } from '#lib/server/notes/note-html.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { workerPool } from '#lib/server/render/note-render.ts';
import { rememberTimeout } from '#lib/server/render/timeouts.ts';
import { load } from './+page.server';

/*
 * The history page renders a version in the reader's browser (decision 0151): the server sends
 * the version's markdown and a render input with no other note in it, and runs no job in its
 * worker pool.
 */

type HistoryPage = {
	title: string;
	shown: { version: number; content: string; render: NoteRender | null } & Record<string, unknown>;
} & Record<string, unknown>;

let owner: string;
let other: string;

const FIRST = '# Plano antigo\n\nVer ![[Menu]], [[Menu]] e ![[Alheia]].';
const SECOND = '---\ntitle: Plano novo\n---\nSó texto.';

/** The history page's data, as the owner opens version `v` of `path`. */
async function pageData(path: string, v?: number) {
	const url = new URL(`http://localhost/history/${path}${v ? `?v=${v}` : ''}`);
	const event = {
		params: { path },
		locals: { user: { id: owner } },
		url,
		cookies: { get: () => undefined }
	};
	return (await load(event as never)) as unknown as HistoryPage;
}

beforeEach(async () => {
	vi.spyOn(engine, 'afterNoteCreated').mockResolvedValue();
	owner = await createUser('Ana');
	other = await createUser('Rui');
	const site = siteScope(owner);
	await service.writeNote(site, 'Menu.md', 'TEXTO DO MENU');
	await service.writeNote(site, 'Plano.md', FIRST);
	await service.writeNote(site, 'Plano.md', SECOND);
	await service.writeNote(siteScope(other), 'Alheia.md', 'TEXTO DE OUTRA PESSOA');
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('the history page', () => {
	it('sends the version and its render input, no HTML, and runs no job in the pool', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		const page = await pageData('Plano.md', 1);
		expect(run).not.toHaveBeenCalled();
		expect(page.shown).not.toHaveProperty('html');
		expect(page.shown.version).toBe(1);
		expect(page.shown.content).toBe(FIRST);
		expect(stringify(page)).not.toMatch(/<(p|a|h1|h2|div|span)[\s>]/);
		// The browser renders it as the server's renderer would.
		const render = page.shown.render!;
		const html = renderNote(FIRST, { ...contextOptions(render.context), ...render.words });
		expect(html).toContain('Plano antigo');
		expect(html).toContain('wikilink-missing');
	});

	it('sends no other note: neither an embedded note nor one the reader cannot open', async () => {
		const page = await pageData('Plano.md', 1);
		expect(page.shown.render?.context.notes.size).toBe(0);
		const sent = stringify(page);
		expect(sent).not.toContain('TEXTO DO MENU');
		expect(sent).not.toContain('TEXTO DE OUTRA PESSOA');
	});

	it('sends nothing for the version title: the browser gives it with the render', async () => {
		const page = await pageData('Plano.md', 1);
		expect(Object.keys(page).sort()).toEqual([
			'current',
			'noteSize',
			'path',
			'shown',
			'title',
			'versions'
		]);
		expect(Object.keys(page.shown).sort()).toEqual(['content', 'createdAt', 'render', 'version']);
	});

	it('names the note in its back link by its title now, without a parse', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		expect((await pageData('Plano.md', 1)).title).toBe('Plano novo');
		expect((await pageData('Plano.md')).title).toBe('Plano novo');
		const plano = and(eq(note.ownerId, owner), eq(note.path, 'Plano.md'));
		const [row] = await db.select({ pageMeta: note.pageMeta }).from(note).where(plano);
		// Page metadata parsed from another text (a parse still pending) does not count: the
		// stored front matter's title does, else the file name.
		const stale = { ...row.pageMeta!, title: 'Velho', text: 'another text' };
		await db
			.update(note)
			.set({ pageMeta: stale, frontmatter: { title: 'Da frente' } })
			.where(plano);
		expect((await pageData('Plano.md', 1)).title).toBe('Da frente');
		await db.update(note).set({ pageMeta: null, frontmatter: {} }).where(plano);
		expect((await pageData('Plano.md', 1)).title).toBe('Plano');
		expect(run).not.toHaveBeenCalled();
	});

	it('renders a text that ran out of time on the server: no memory is read for a version', async () => {
		await rememberTimeout(owner, FIRST);
		const page = await pageData('Plano.md', 1);
		expect(page.shown.render).not.toBeNull();
		expect(page.shown.content).toBe(FIRST);
	});

	it('restores a version as before', async () => {
		const { restoreVersion } = await import('#lib/server/notes/history.ts');
		await restoreVersion(owner, 'Plano.md', 1);
		const [row] = await db
			.select({ content: note.content })
			.from(note)
			.where(and(eq(note.ownerId, owner), eq(note.path, 'Plano.md')));
		expect(row.content).toBe(FIRST);
	});
});
