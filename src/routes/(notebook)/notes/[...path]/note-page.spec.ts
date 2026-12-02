import { and, eq, inArray, ne } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../../tests/helpers/users';
import { shareAccepted } from '../../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { note, user } from '#lib/server/db/schema.ts';
import * as engine from '#lib/server/emails/engine.ts';
import type { RenderJob } from '#lib/server/render/jobs.ts';
import { logger } from '#lib/server/logger.ts';
import { workerPool } from '#lib/server/render/note-render.ts';
import { RenderFailed } from '#lib/server/render/pool.ts';
import { REPARSE_MAX_ATTEMPTS, reparsePendingNotes } from '#lib/server/notes/reparse.ts';
import type { NoteRender } from '#lib/server/notes/note-html.ts';
import { rememberTimeout } from '#lib/server/render/timeouts.ts';
import { plainNoteHtml } from '#lib/notes/plain-note.ts';
import { renderNote } from '#lib/markdown/render.ts';
import { contextOptions } from '#lib/markdown/render-data.ts';
import { stringify } from 'devalue';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { load } from './+page.server';

let owner: string;

type PageNote = {
	content: string;
	render: NoteRender | null;
} & Record<string, unknown>;

/** The note page's data, as the signed-in person opens it. */
async function pageData(path: string, userId = owner) {
	const event = {
		params: { path },
		locals: { user: { id: userId } },
		cookies: { get: () => undefined },
		depends: () => undefined
	};
	return (await load(event as never)) as unknown as { note: PageNote };
}

/** The HTML the browser makes of the page's render input: the same renderer as the worker's. */
function htmlOf({ content, render }: PageNote): string {
	if (!render) return plainNoteHtml(content);
	return renderNote(content, { ...contextOptions(render.context), ...render.words });
}

/** The page as the reader sees it once the browser rendered the note. */
async function view(path: string, userId = owner) {
	const { note: data } = await pageData(path, userId);
	const { title, description, tags, properties, movedLinks } = data;
	return { title, description, tags, properties, html: htmlOf(data), movedLinks };
}

/** The jobs the pool was given: their kinds, with an analyze job's `targets` flag and a targets job's notes. */
function jobsOf(run: { mock: { calls: unknown[][] } }): string[] {
	return run.mock.calls.map(([job]) => {
		const j = job as RenderJob;
		if (j.kind === 'analyze') return j.targets ? 'analyze+targets' : 'analyze';
		if (j.kind === 'targets') return `targets(${j.notes.map((n) => n.path).join(', ')})`;
		return j.kind;
	});
}

/** Sets the metadata columns of the owner's notes at `paths`. */
async function setMeta(paths: string[], set: Partial<typeof note.$inferInsert>) {
	await db
		.update(note)
		.set(set)
		.where(and(eq(note.ownerId, owner), inArray(note.path, paths)));
}

/** Whether each of the owner's notes at `paths` is pending, in that order. */
async function pendingOf(paths: string[]): Promise<boolean[]> {
	const rows = await db
		.select({ path: note.path, pending: note.metaPending })
		.from(note)
		.where(and(eq(note.ownerId, owner), inArray(note.path, paths)));
	return paths.map((path) => rows.find((r) => r.path === path)?.pending ?? false);
}

const PLAN =
	'---\ntitle: Plano de maio\ndescription: O plano  do mês\nstatus: aberto\ntags: [casa]\nmeta:\n  zeta: 1\n  alfa: 2\n---\n# Plano de maio\n\nTexto #obra com [[Menu]], [[Sem nota]], [o menu](Menu.md) e [fora](../Fora.md).\n\n![[Menu]]';

beforeEach(async () => {
	vi.spyOn(engine, 'afterNoteCreated').mockResolvedValue();
	owner = await createUser('Ana');
	const site = siteScope(owner);
	await service.writeNote(site, 'Projetos/Plano.md', PLAN);
	await service.writeNote(
		site,
		'Projetos/Menu.md',
		'## Pratos\n\nBacalhau [[Plano]] [o fora](../Fora.md)'
	);
	await service.writeNote(site, 'Fora.md', 'fora');
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe('the note page (decisions 0146 and 0150)', () => {
	it('takes nothing from the worker pool when the write stored the metadata', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		const page = await view('Projetos/Plano.md');
		expect(jobsOf(run)).toEqual([]);
		expect(page).toMatchObject({
			title: 'Plano de maio',
			description: 'O plano do mês',
			tags: ['casa', 'obra'],
			properties: [
				{ key: 'status', value: 'aberto' },
				{ key: 'meta', value: '{"zeta":1,"alfa":2}' }
			],
			movedLinks: []
		});
		expect(page.html).toContain('Bacalhau');
		expect(page.html).toContain('<a href="/notes/Projetos/Menu.md">o menu</a>');
		expect(page.html).toContain('<a href="/notes/Fora.md">fora</a>');
		expect(page.html).toContain('<span class="wikilink-missing"');
		// The leading heading is the title: the page leaves it out.
		expect(page.html).not.toContain('<h1');
	});

	it('sends the markdown and the render input, and no HTML', async () => {
		const { note: data } = await pageData('Projetos/Plano.md');
		expect(data).not.toHaveProperty('html');
		expect(data.content).toBe(PLAN);
		const sent = stringify(data);
		expect(sent).not.toMatch(/<(p|a|h2|div|span)[\s>]/);
		expect([...(data.render?.context.notes.keys() ?? [])]).toEqual([
			'Projetos/Plano.md',
			'Projetos/Menu.md'
		]);
		expect(data.render?.words).toMatchObject({ title: 'Plano de maio' });
	});

	it('sends plain text for a text that ran out of time for the reader a moment ago', async () => {
		await rememberTimeout(owner, PLAN);
		const run = vi.spyOn(workerPool(), 'run');
		const { note: data } = await pageData('Projetos/Plano.md');
		expect(jobsOf(run)).toEqual([]);
		expect(data.render).toBeNull();
		expect(data.title).toBe('Plano');
		expect(htmlOf(data)).toBe(plainNoteHtml(PLAN));
		expect(htmlOf(data)).toContain('note-render-fallback');
	});

	it('parses a note the background job gave up on, ends its pending state and renders it in the browser', async () => {
		const stored = await view('Projetos/Plano.md');
		await setMeta(['Projetos/Plano.md'], {
			metaPending: true,
			metaAttempts: REPARSE_MAX_ATTEMPTS
		});
		const run = vi.spyOn(workerPool(), 'run');
		const { note: data } = await pageData('Projetos/Plano.md');
		// As for any pending note: a parse without the targets, then the note's targets.
		expect(jobsOf(run)).toEqual(['analyze', 'targets(Projetos/Plano.md)']);
		run.mockRestore();
		expect(data.render).not.toBeNull();
		const { title, description, tags, properties } = stored;
		expect(data).toMatchObject({ title, description, tags, properties });
		expect(htmlOf(data)).toBe(stored.html);
		// The parse stored the metadata, so the next view parses nothing.
		expect(await pendingOf(['Projetos/Plano.md'])).toEqual([false]);
		const next = vi.spyOn(workerPool(), 'run');
		expect(await view('Projetos/Plano.md')).toEqual(stored);
		expect(jobsOf(next).filter((job) => job.startsWith('analyze'))).toEqual([]);
	});

	it('sends plain text for a note the background job gave up on when it timed out for the reader a moment ago', async () => {
		await setMeta(['Projetos/Plano.md'], {
			metaPending: true,
			metaAttempts: REPARSE_MAX_ATTEMPTS
		});
		await rememberTimeout(owner, PLAN);
		const run = vi.spyOn(workerPool(), 'run');
		const { note: data } = await pageData('Projetos/Plano.md');
		expect(jobsOf(run)).toEqual([]);
		expect(data.render).toBeNull();
		expect(data.title).toBe('Plano');
		expect(htmlOf(data)).toBe(plainNoteHtml(PLAN));
		expect(await pendingOf(['Projetos/Plano.md'])).toEqual([true]);
	});

	it('logs a gave-up parse once per note in the process, however many views it gets', async () => {
		await setMeta(['Projetos/Plano.md'], {
			metaPending: true,
			metaAttempts: REPARSE_MAX_ATTEMPTS
		});
		// Its parse is cut, so the note stays in that state for each view.
		vi.spyOn(workerPool(), 'run').mockRejectedValue(new RenderFailed('cut'));
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		await pageData('Projetos/Plano.md');
		await pageData('Projetos/Plano.md');
		await pageData('Projetos/Plano.md');
		const gaveUp = warn.mock.calls.filter(([fields]) => {
			return (fields as { reason?: string }).reason === 'ParseGaveUp';
		});
		expect(gaveUp).toHaveLength(1);
		expect(await pendingOf(['Projetos/Plano.md'])).toEqual([true]);
	});

	it('keeps the moved-links notice of a note whose parse the background job gave up on and a view could not parse', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Projetos/Velho.md', 'velho');
		await service.writeNote(site, 'Pessoal/Ligado.md', '# Ligado\n\nVer [[Velho]].');
		// An assistant limited to Projetos moves the note: the link outside its folder stays.
		const limited = { ...site, agent: true, folderPaths: ['Projetos'], sharedFolderIds: [] };
		await service.moveNote(limited, 'Projetos/Velho.md', 'Projetos/Novo.md');
		const before = await view('Pessoal/Ligado.md');
		expect(before.movedLinks).toEqual([{ target: 'Velho', path: 'Projetos/Novo.md' }]);

		await setMeta(['Pessoal/Ligado.md'], {
			metaPending: true,
			metaAttempts: REPARSE_MAX_ATTEMPTS
		});
		// The view's parse is cut: the note shows as plain text, with what is stored of it.
		const run = vi.spyOn(workerPool(), 'run').mockRejectedValue(new RenderFailed('cut'));
		const after = await view('Pessoal/Ligado.md');
		expect(jobsOf(run)).toEqual(['analyze']);
		expect(after.movedLinks).toEqual(before.movedLinks);
		// The title of the last parse: the stored front matter has none.
		expect(after.title).toBe('Ligado');
		expect(after.html).toContain('note-render-fallback');
		expect(await pendingOf(['Pessoal/Ligado.md'])).toEqual([true]);
	});

	/** The page's jobs when nothing is stored: a parse and the targets of each level. */
	const BEFORE = ['analyze', 'targets(Projetos/Plano.md)', 'targets(Projetos/Menu.md)'];

	it('shows the same page for a pending note, which it parses as before', async () => {
		const stored = await view('Projetos/Plano.md');

		// Pending: the page parses the note without the targets, and leaves them to the job.
		await setMeta(['Projetos/Plano.md', 'Projetos/Menu.md'], { metaPending: true });
		let run = vi.spyOn(workerPool(), 'run');
		expect(await view('Projetos/Plano.md')).toEqual(stored);
		expect(jobsOf(run)).toEqual(BEFORE);
		run.mockRestore();
		expect(await pendingOf(['Projetos/Plano.md', 'Projetos/Menu.md'])).toEqual([true, true]);
		// The job serves every person: only these notes, not the ones earlier tests left.
		await db
			.update(note)
			.set({ metaPending: false })
			.where(and(ne(note.ownerId, owner), eq(note.metaPending, true)));
		await reparsePendingNotes(new Date(), { budgetMs: 60_000 });
		expect(await pendingOf(['Projetos/Plano.md', 'Projetos/Menu.md'])).toEqual([false, false]);
		run = vi.spyOn(workerPool(), 'run');
		expect(await view('Projetos/Plano.md')).toEqual(stored);
		expect(jobsOf(run)).toEqual([]);
		run.mockRestore();

		// A note stored before the page metadata: parsed as before, not stored by a view.
		await setMeta(['Projetos/Plano.md', 'Projetos/Menu.md'], {
			metaPending: false,
			metaAttempts: 0,
			pageMeta: null
		});
		run = vi.spyOn(workerPool(), 'run');
		expect(await view('Projetos/Plano.md')).toEqual(stored);
		expect(jobsOf(run)).toEqual(BEFORE);
	});

	it('renders a note a move left pending, and its outline, with no targets in the parse', async () => {
		const site = siteScope(owner);
		await service.moveNote(site, 'Projetos/Menu.md', 'Projetos/Carta.md');
		expect(await pendingOf(['Projetos/Plano.md'])).toEqual([true]);
		const run = vi.spyOn(workerPool(), 'run');
		const page = await view('Projetos/Plano.md');
		expect(page.html).not.toContain('note-render-fallback');
		expect(page.html).toContain('Bacalhau');
		const outline = await service.readNote(site, 'Projetos/Plano.md', { outline: true });
		expect(outline.outline?.length).toBeGreaterThan(0);
		// A read waits for its parse: the targets would cost it about one more.
		const analyses = jobsOf(run).filter((job) => job.startsWith('analyze'));
		expect(analyses).toEqual(['analyze', 'analyze']);
	});

	it('does not use page metadata parsed from another text', async () => {
		await view('Projetos/Plano.md');
		// As a write of an earlier release leaves it: new text and metadata, the page metadata as it was.
		const text = PLAN.replace('title: Plano de maio', 'title: Plano de junho');
		await setMeta(['Projetos/Plano.md'], { content: text });
		const run = vi.spyOn(workerPool(), 'run');
		expect((await view('Projetos/Plano.md')).title).toBe('Plano de junho');
		expect(jobsOf(run)).toEqual(['analyze', 'targets(Projetos/Plano.md)']);
	});

	it('resolves the stored markdown links from the place the note has for each reader', async () => {
		const friend = await createUser('Rui');
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, friend));
		const [folderId] = await service.folderIdsByPath(owner, ['Projetos']);
		await shareAccepted({ ownerId: owner, folderId, email, access: 'read' });

		const run = vi.spyOn(workerPool(), 'run');
		const page = await view('@Projetos/Plano.md', friend);
		expect(jobsOf(run)).toEqual([]);
		expect(page.html).toMatch(/<a href="\/notes\/(@|%40)Projetos\/Menu\.md">o menu<\/a>/);
		// Outside the share: no note the reader can open.
		expect(page.html).toContain('<span class="wikilink-missing" title="');
		expect(page.html).not.toContain('href="/notes/Fora.md"');
		expect(page.html).toContain('Bacalhau');
		// Nothing of the note outside the share reaches the reader's browser.
		const { note: data } = await pageData('@Projetos/Plano.md', friend);
		const links = [...(data.render?.context.notes.values() ?? [])].flatMap((n) =>
			n ? [...n.links.values()] : []
		);
		expect(links.filter((target) => target && !target.path.startsWith('@Projetos/'))).toEqual([]);
		expect(stringify(data)).not.toContain('/notes/Fora');
	});

	it('sends nothing of a private folder or of notes outside a share through an embed of an embed', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Partilha/Plano.md', 'Plano\n\n![[Carta]]\n\n![[Carta#Pratos]]');
		// The embedded note embeds a private note and a note outside the share, and links both.
		await service.writeNote(
			site,
			'Partilha/Carta.md',
			'## Pratos\n\nBacalhau\n\n![[Partilha/Diário/hoje]]\n\n![[Pessoal/x]]\n\n[[Pessoal/x]] [y](../Pessoal/y.md)\n\n## Outro\n\nsobremesa'
		);
		await service.writeNote(site, 'Partilha/Diário/hoje.md', 'SECRETOPRIV ![[Pessoal/x]]');
		await service.writeNote(site, 'Pessoal/x.md', 'PESSOALX');
		await service.writeNote(site, 'Pessoal/y.md', 'PESSOALY');
		await service.setFolderFlags(owner, 'Partilha/Diário', { isPrivate: true });
		const friend = await createUser('Rui');
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, friend));
		const [folderId] = await service.folderIdsByPath(owner, ['Partilha']);
		await shareAccepted({ ownerId: owner, folderId, email, access: 'read' });

		const run = vi.spyOn(workerPool(), 'run');
		const { note: data } = await pageData('@Partilha/Plano.md', friend);
		expect(jobsOf(run)).toEqual([]);
		const sent = stringify(data);
		expect(sent).toContain('Bacalhau');
		// The shared text names them; their texts and paths stay out.
		for (const hidden of ['SECRETOPRIV', 'PESSOALX', 'PESSOALY', 'Pessoal/x.md', 'hoje.md']) {
			expect(sent).not.toContain(hidden);
		}
		expect(sent).not.toMatch(/\/notes\/(%40)?Pessoal/);
		expect([...(data.render?.context.notes.keys() ?? [])].sort()).toEqual([
			'@Partilha/Carta.md',
			'@Partilha/Plano.md'
		]);

		// The owner reads them all.
		const own = stringify((await pageData('Partilha/Plano.md')).note);
		expect(own).toContain('SECRETOPRIV');
		expect(own).toContain('PESSOALX');
	});
});
