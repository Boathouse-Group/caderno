import { and, eq, inArray, ne } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../../tests/helpers/users';
import { shareAccepted } from '../../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { note, user } from '#lib/server/db/schema.ts';
import * as engine from '#lib/server/emails/engine.ts';
import type { RenderJob } from '#lib/server/render/jobs.ts';
import { workerPool } from '#lib/server/render/note-render.ts';
import { reparsePendingNotes } from '#lib/server/notes/reparse.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { load } from './+page.server';

let owner: string;

/** The note page's data, as the signed-in person opens it. */
async function view(path: string, userId = owner) {
	const event = {
		params: { path },
		locals: { user: { id: userId } },
		cookies: { get: () => undefined },
		depends: () => undefined
	};
	const data = (await load(event as never)) as { note: Record<string, unknown> };
	const { title, description, tags, properties, html, movedLinks } = data.note;
	return { title, description, tags, properties, html, movedLinks };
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

describe('the note page (decision 0146)', () => {
	it('takes only the render from the worker pool when the write stored the metadata', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		const page = await view('Projetos/Plano.md');
		expect(jobsOf(run)).toEqual(['render']);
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

	/** The page's jobs when nothing is stored: a parse, the targets of each level, the render. */
	const BEFORE = ['analyze', 'targets(Projetos/Plano.md)', 'targets(Projetos/Menu.md)', 'render'];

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
		expect(jobsOf(run)).toEqual(['render']);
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
		expect(jobsOf(run)).toEqual(['analyze', 'targets(Projetos/Plano.md)', 'render']);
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
		expect(jobsOf(run)).toEqual(['render']);
		expect(page.html).toMatch(/<a href="\/notes\/(@|%40)Projetos\/Menu\.md">o menu<\/a>/);
		// Outside the share: no note the reader can open.
		expect(page.html).toContain('<span class="wikilink-missing" title="');
		expect(page.html).not.toContain('href="/notes/Fora.md"');
		expect(page.html).toContain('Bacalhau');
	});
});
