import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { renderNote } from '#lib/markdown/render.ts';
import { rendererWords } from '#lib/markdown/words.ts';
import { LARGE_NOTE_BYTES } from '#lib/notes/limits.ts';
import { SPLIT_ADVICE } from '#lib/notes/skills.ts';
import { db } from '#lib/server/db/index.ts';
import { note } from '#lib/server/db/schema.ts';
import { NoteError, siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as notes from '#lib/server/notes/service.ts';
import {
	matchFolder,
	pickIndexNote,
	pickPlaybook,
	sessionText,
	startSession
} from '#lib/server/notes/session.ts';
import { connectorInstructions } from '#lib/server/mcp/instructions.ts';
import { fence, quoted } from '#lib/server/mcp/fence.ts';
import { skillDirs } from '#lib/server/mcp/skills-extension.ts';
import { isLockedPath, isPlaybookPath } from './constants';
import {
	baseCopyContent,
	baseCopyPath,
	baseSkills,
	getSkill,
	listSkills,
	newerDefault,
	skillOrigin,
	skillSlug,
	type Skill
} from './skills';

let userId: string;
let site: Scope;
const agent = (over: Partial<Scope> = {}): Scope => ({
	userId,
	connectionId: null,
	canWrite: true,
	folderPaths: null,
	agent: true,
	...over
});

beforeEach(async () => {
	userId = await createUser();
	site = siteScope(userId);
});

describe('skills', () => {
	it('ships base skills with a name and a description', () => {
		expect(baseSkills.map((s) => s.name)).toEqual([
			'note-conventions',
			'save-session-decisions',
			'session-start-playbook',
			'using-the-notebook',
			'welcome-interview'
		]);
		for (const s of baseSkills) expect(s.description.length).toBeGreaterThan(20);
	});

	it('has the advice on splitting a note where the editor links to', () => {
		const skill = baseSkills.find((s) => s.name === SPLIT_ADVICE.skill)!;
		const [, rest] = skill.body.split('\n## Small notes and MOCs\n');
		const html = renderNote(skill.body, { words: rendererWords('en'), resolveLink: () => null });
		expect(html).toContain(`<h2 id="${SPLIT_ADVICE.heading}">Small notes and MOCs`);
		const section = rest.split('\n## ')[0];
		expect(section).toContain('about 15,000 characters');
		expect(section).toContain(`Above ${LARGE_NOTE_BYTES / 1024} KB of text a split is overdue`);
	});

	it('turns notes in Skills folders into user and folder skills', async () => {
		await notes.writeNote(
			site,
			'Skills/Tone.md',
			'---\nname: My Tone\ndescription: How I like answers.\n---\nShort answers.'
		);
		await notes.writeNote(
			site,
			'Restaurante/Skills/Arranque do projeto.md',
			'# Arranque\n\nLê o índice primeiro.'
		);
		await notes.writeNote(site, 'Restaurante/Plan.md', 'not a skill');
		const own = (await listSkills(site)).filter((s) => s.kind !== 'base');
		expect(own.map((s) => [s.kind, s.name, s.folder, s.description])).toEqual([
			['user', 'my-tone', null, 'How I like answers.'],
			['folder', 'arranque-do-projeto', 'Restaurante', 'Lê o índice primeiro.']
		]);
		expect((await getSkill(site, 'my tone')).body).toBe('Short answers.');
		expect((await getSkill(site, 'Restaurante/Skills/Arranque do projeto.md')).kind).toBe('folder');
		await expect(getSkill(site, 'nope')).rejects.toBeInstanceOf(NoteError);
	});

	it('lets a person override a base skill and hides skills outside the scope', async () => {
		await notes.writeNote(site, 'Skills/note-conventions.md', 'Mine.');
		expect((await getSkill(site, 'note-conventions')).body).toBe('Mine.');

		await notes.writeNote(site, 'Diary/Skills/secret.md', 'x');
		await notes.writeNote(site, 'Work/Skills/standup.md', 'y');
		await notes.setFolderFlags(userId, 'Diary', { isPrivate: true });
		const scoped = (await listSkills(agent({ folderPaths: ['Work'] }))).map((s) => s.name);
		expect(scoped).toContain('standup');
		expect(scoped).not.toContain('secret');
		expect(scoped).not.toContain('note-conventions'.concat('-x'));
		const all = (await listSkills(agent())).map((s) => s.name);
		expect(all).not.toContain('secret');
	});

	it("serves one skill per built-in name: the person's copy when there is one", async () => {
		const base = baseSkills.find((s) => s.name === 'note-conventions')!;
		const content = baseCopyContent('note-conventions')!;
		expect(content).toMatch(
			/^---\nname: note-conventions\n[\s\S]*\ndefault-version: "[0-9a-f]{12}"\n---\n/
		);
		expect(baseCopyContent('nope')).toBeNull();
		await notes.writeNote(site, baseCopyPath('note-conventions'), content, { expectedVersion: 0 });

		const skills = await listSkills(agent());
		const named = skills.filter((s) => s.name === 'note-conventions');
		expect(named).toHaveLength(1);
		const copy = named[0];
		expect([copy.kind, copy.path, copy.replacesBase]).toEqual([
			'user',
			'Skills/note-conventions.md',
			true
		]);
		expect(copy.body).toBe(base.body);
		expect(newerDefault(copy, base)).toBe(false);
		expect(skillOrigin(copy)).toBe('yours, replaces the built-in one; Skills/note-conventions.md');
		expect(skillDirs(skills).filter((d) => d.endsWith('/note-conventions'))).toEqual([
			'user/note-conventions'
		]);
		const text = connectorInstructions(agent(), skills);
		expect(text.match(/^- note-conventions /gm)).toHaveLength(1);
		expect(text).toContain('- note-conventions [yours, replaces the built-in one;');
		expect((await getSkill(agent(), 'note-conventions')).path).toBe('Skills/note-conventions.md');

		// A copy made from an older default says so; one written by hand never does.
		expect(newerDefault({ ...copy, defaultVersion: '000000000000' }, base)).toBe(true);
		expect(newerDefault({ ...copy, defaultVersion: null }, base)).toBe(false);
		// An unquoted all-digit version, as a person may leave it, still counts.
		await notes.writeNote(
			site,
			'Skills/note-conventions.md',
			content.replace(/default-version: .*/, 'default-version: 000000000000')
		);
		const digits = (await listSkills(agent())).find((s) => s.name === 'note-conventions')!;
		expect(newerDefault(digits, base)).toBe(true);

		// A connection that cannot see Skills/ gets the built-in text.
		const scoped = await listSkills(agent({ folderPaths: ['Work'] }));
		expect(scoped.find((s) => s.name === 'note-conventions')?.source).toBe('base');

		// Back to the default: the copy goes to the recycle bin and the built-in skill returns.
		await notes.deleteNote(site, 'Skills/note-conventions.md');
		expect((await getSkill(agent(), 'note-conventions')).source).toBe('base');
	});

	it('teaches note descriptions, and leaves a copy of an older default as it is', async () => {
		const base = baseSkills.find((s) => s.name === 'note-conventions')!;
		expect(base.body).toContain('Give every note a `description` in the front matter');
		expect(base.body).toContain('Pick notes by their description in `search_notes` results');
		expect((await getSkill(agent(), 'note-conventions')).body).toBe(base.body);

		// A copy made before the change keeps its own text, and the page offers the newer default.
		const older = baseCopyContent('note-conventions')!
			.replace(/default-version: .*/, 'default-version: "0123456789ab"')
			.replace(/^- Give every note a `description`.*\n/m, '');
		await notes.writeNote(site, baseCopyPath('note-conventions'), older, { expectedVersion: 0 });
		const copy = await getSkill(agent(), 'note-conventions');
		expect(copy.source).toBe('own');
		expect(copy.body).not.toContain('Give every note a `description`');
		expect(newerDefault(copy, base)).toBe(true);
	});

	it('indexes skills in the connector instructions', async () => {
		await notes.writeNote(site, 'Skills/tone.md', '---\ndescription: Be brief.\n---\nx');
		const text = connectorInstructions(agent(), await listSkills(agent()));
		expect(text).toContain('start_session');
		expect(text).toContain('- tone [yours; Skills/tone.md]: Be brief.');
		expect(text).toContain('- using-the-notebook [built in]');
	});

	it('makes safe slugs', () => {
		expect(skillSlug('Arranque do Projeto!')).toBe('arranque-do-projeto');
		expect(skillSlug('***')).toBe('skill');
	});
});

describe('start_session', () => {
	it('matches folders ignoring case and accents, preferring exact names', () => {
		const folders = ['Projetos', 'Projetos/Restaurante', 'Projetos/Restaurante Novo', 'Saúde'].map(
			(path) => ({ path })
		);
		expect(matchFolder('restaurante', folders)?.path).toBe('Projetos/Restaurante');
		expect(matchFolder('saude', folders)?.path).toBe('Saúde');
		expect(matchFolder('rest', folders)?.path).toBe('Projetos/Restaurante');
		expect(matchFolder('xyz', folders)).toBeNull();
	});

	it('picks the index note of a folder', () => {
		const pick = (paths: string[]) =>
			pickIndexNote(
				'P/Rest',
				paths.map((path) => ({ path, tags: [], frontmatter: {} }))
			)?.path;
		expect(pick(['P/Rest/a.md', 'P/Rest/Rest.md'])).toBe('P/Rest/Rest.md');
		expect(pick(['P/Rest/a.md', 'P/Rest/00 - Rest.md'])).toBe('P/Rest/00 - Rest.md');
		expect(pick(['P/Rest/a.md', 'P/Rest/README.md'])).toBe('P/Rest/README.md');
		expect(pick(['P/Rest/a.md', 'P/Rest/sub/Rest.md'])).toBeUndefined();
		// A map of content, by the tags and front matter its last write stored.
		const candidates: { path: string; tags: string[]; frontmatter: Record<string, unknown> }[] = [
			{ path: 'P/Rest/a.md', tags: [], frontmatter: {} },
			{ path: 'P/Rest/b.md', tags: ['MOC'], frontmatter: {} }
		];
		expect(pickIndexNote('P/Rest', candidates)?.path).toBe('P/Rest/b.md');
		candidates[1].tags = [];
		expect(pickIndexNote('P/Rest', candidates)).toBeUndefined();
		expect(
			pickIndexNote('P/Rest', [{ path: 'P/Rest/c.md', tags: [], frontmatter: { type: 'moc' } }])
				?.path
		).toBe('P/Rest/c.md');
	});

	it('returns the index, the folder rules and recent notes in one call', async () => {
		await notes.writeNote(
			site,
			'Projetos/Restaurante/Restaurante.md',
			'# Restaurante\n\n- [[Localizações]]'
		);
		await notes.writeNote(site, 'Projetos/Restaurante/Localizações.md', 'Graça ou Alvalade');
		await notes.writeNote(site, 'Projetos/Skills/projetos.md', 'Datas em ISO.');
		await notes.writeNote(
			site,
			'Projetos/Restaurante/Skills/regras.md',
			'Fala de custos em euros.'
		);
		const s = await startSession(agent(), 'restaurante');
		expect(s.folder).toBe('Projetos/Restaurante');
		expect(s.index?.path).toBe('Projetos/Restaurante/Restaurante.md');
		expect(s.rules.map((r) => r.name).sort()).toEqual(['projetos', 'regras']);
		expect(s.recent.map((n) => n.path)).toEqual(['Projetos/Restaurante/Localizações.md']);
		const text = sessionText(s);
		expect(text).toContain('Fala de custos em euros.');
		expect(text).toContain('- [[Localizações]]');
	});

	it('finds a playbook only by its name, directly in the folder', () => {
		const pick = (paths: string[]) =>
			pickPlaybook(
				'P/Rest',
				paths.map((path) => ({ path }))
			)?.path ?? null;
		expect(pick(['P/Rest/a.md', 'P/Rest/playbook.md'])).toBe('P/Rest/playbook.md');
		expect(pick(['P/Rest/PLAYBOOK.md'])).toBe('P/Rest/PLAYBOOK.md');
		expect(pick(['P/Rest/Pláybook.md'])).toBe('P/Rest/Pláybook.md');
		expect(pick(['P/Rest/sub/Playbook.md', 'P/Playbook.md'])).toBeNull();
		expect(pick(['P/Rest/Playbook old.md'])).toBeNull();
	});

	it('never names a note inside a Skills folder as the playbook', async () => {
		expect(pickPlaybook('P/Skills', [{ path: 'P/Skills/playbook.md' }])).toBeNull();
		expect(pickPlaybook('Skills', [{ path: 'Skills/Playbook.md' }])).toBeNull();
		expect(pickPlaybook('P/Skills', [{ path: 'P/Skills/Playbook.md' }])).toBeNull();

		await notes.writeNote(site, 'Obra/Obra.md', '# Obra');
		await notes.writeNote(site, 'Obra/Skills/playbook.md', 'Not a playbook.');
		for (const topic of ['Skills', 'Obra']) {
			expect((await startSession(agent(), topic)).playbook, topic).toBeNull();
		}
	});

	it('names the same twin of the playbook name in every session', async () => {
		// Two notebooks with the same twins. Neither the order they were written in nor their
		// sizes (the order of the table's index) may decide which one is named.
		const named: (string | null)[] = [];
		for (const twins of [
			[
				['Obra/playbook.md', 1],
				['Obra/Playbook.md', 9]
			],
			[
				['Obra/Playbook.md', 1],
				['Obra/playbook.md', 9]
			]
		] as const) {
			const owner = await createUser();
			await notes.writeNote(siteScope(owner), 'Obra/Obra.md', '# Obra');
			for (const [path, size] of twins) {
				await notes.writeNote(siteScope(owner), path, 'x'.repeat(size));
			}
			named.push((await startSession(agent({ userId: owner }), 'obra')).playbook);
		}
		expect(named[0]).toMatch(/^Obra\/[Pp]laybook\.md$/);
		expect(named[1]).toBe(named[0]);
	});

	it('points to the playbook when the folder has one, and only then', async () => {
		await notes.writeNote(site, 'Obra/Obra.md', '# Obra');
		await notes.writeNote(site, 'Obra/Notas.md', 'x');
		const without = await startSession(agent(), 'obra');
		expect(without.playbook).toBeNull();
		expect(sessionText(without)).not.toContain('## Playbook');

		await notes.writeNote(site, 'Obra/Playbook.md', '1. Read [[Obra]].');
		const s = await startSession(agent(), 'obra');
		expect(s.playbook).toBe('Obra/Playbook.md');
		expect(s.recent.map((n) => n.path)).toEqual(['Obra/Notas.md']);
		const text = sessionText(s);
		expect(text).toContain('## Playbook\n\n[path: "Obra/Playbook.md"]');
		expect(text).toContain('session-start-playbook');
		// The server names the playbook; its text is not in the result.
		expect(text).not.toContain('1. Read [[Obra]].');
		// A playbook outside the connection's folders is not named.
		expect((await startSession(agent({ folderPaths: ['Outra'] }), 'obra')).playbook).toBeNull();
	});

	it('finds the playbook of a folder with more notes than the session reads', async () => {
		await notes.writeNote(site, 'Obra/Obra.md', '# Obra');
		await notes.writeNote(site, 'Obra/playbook.md', '1. Read [[Obra]].');
		const later = new Date(Date.now() + 60_000);
		await db.insert(note).values(
			Array.from({ length: 305 }, (_, i) => ({
				ownerId: userId,
				path: `Obra/Nota ${i}.md`,
				content: 'x',
				updatedAt: later
			}))
		);
		const s = await startSession(agent(), 'obra');
		expect(s.recent).toHaveLength(15);
		expect(s.playbook).toBe('Obra/playbook.md');
	});

	it('treats a twin of the name as a playbook, and locks it like a skill', () => {
		for (const path of [
			'P/Playbook.md',
			'P/playbook.md',
			'P/PLAYBOOK.MD',
			'P/Pláybook.md',
			'P/Playbook .md',
			'P/PlaybooK.md',
			'P/Playbooḱ.md'
		]) {
			expect(isPlaybookPath(path), path).toBe(true);
			expect(isLockedPath(path), path).toBe(true);
		}
		for (const path of ['P/Playbook old.md', 'P/Playbooks.md', 'P/Play book.md', 'P/Notas.md']) {
			expect(isPlaybookPath(path), path).toBe(false);
			expect(isLockedPath(path), path).toBe(false);
		}
		expect(isLockedPath('P/Skills/x.md')).toBe(true);
	});

	it('names the person’s own playbook after any change of theirs, with no author check', async () => {
		await notes.writeNote(site, 'Obra/Obra.md', '# Obra');
		await notes.writeNote(site, 'Obra/Playbook.md', 'v1');
		// The person's own write connection changes it, as it changes their skills.
		await notes.writeNote(agent(), 'Obra/Playbook.md', 'v2');
		await notes.moveNote(site, 'Obra/Obra.md', 'Obra/Obra MOC.md');
		const s = await startSession(agent(), 'obra');
		expect(s.playbook).toBe('Obra/Playbook.md');
		expect(s.recent.map((n) => n.path)).not.toContain('Obra/Playbook.md');
		expect(sessionText(s)).not.toContain('left out');
	});

	it('lets the person’s connections write a playbook under the same rules as a skill', async () => {
		await notes.writeNote(site, 'Obra/Playbook.md', 'v1');
		await notes.writeNote(site, 'Obra/Skills/regras.md', 'r1');
		const readOnly = agent({ canWrite: false });
		for (const path of ['Obra/Playbook.md', 'Obra/Skills/regras.md']) {
			await expect(notes.writeNote(readOnly, path, 'x')).rejects.toMatchObject({
				code: 'read_only',
				reason: 'access'
			});
			await notes.setNoteProtected(userId, path, true);
			await expect(notes.writeNote(agent(), path, 'x')).rejects.toMatchObject({
				code: 'read_only',
				reason: 'protected'
			});
			// The person on the site still changes a protected note.
			await notes.writeNote(site, path, 'v2');
			await notes.setNoteProtected(userId, path, false);
			await notes.writeNote(agent(), path, 'v3');
		}
		await notes.writeNote(agent(), 'Outra/playbook.md', 'new');
		await notes.moveNote(agent(), 'Outra/playbook.md', 'Outra/Notas.md');
		await notes.deleteNote(agent(), 'Outra/Notas.md');
	});

	it('never names a playbook in a private folder to an assistant', async () => {
		await notes.writeNote(site, 'Obra/Obra.md', '# Obra');
		await notes.writeNote(site, 'Obra/Playbook.md', 'v1');
		await notes.setFolderFlags(userId, 'Obra', { isPrivate: true });
		expect((await startSession(agent(), 'obra')).folder).toBeNull();
		expect((await startSession(site, 'obra')).playbook).toBe('Obra/Playbook.md');
	});

	it('suggests notes and folders when nothing matches', async () => {
		await notes.writeNote(site, 'Work/plan.md', 'the kitchen budget');
		const s = await startSession(agent(), 'kitchen');
		expect(s.folder).toBeNull();
		expect(s.hits.map((h) => h.path)).toEqual(['Work/plan.md']);
		expect(sessionText(s)).toContain('Ask the person which folder');
	});
});

describe('where skills come from', () => {
	const skill = (over: Partial<Skill>): Skill => ({
		name: 'tone',
		description: 'Be brief.',
		kind: 'folder',
		folder: '@Projetos',
		path: '@Projetos/Skills/tone.md',
		noteId: null,
		body: 'x',
		updatedAt: null,
		source: 'share',
		sourceName: 'Ana',
		defaultVersion: null,
		replacesBase: false,
		...over
	});

	it('labels each skill by its source, with names quoted', () => {
		expect(skillOrigin(baseSkills[0])).toBe('built in');
		expect(
			skillOrigin(skill({ source: 'own', kind: 'user', folder: null, path: 'Skills/tone.md' }))
		).toBe('yours; Skills/tone.md');
		expect(skillOrigin(skill({}))).toBe(
			'folder shared by "Ana", accepted by the user; rules for "@Projetos/", "@Projetos/Skills/tone.md"'
		);
		expect(skillOrigin(skill({ source: 'team', sourceName: 'Equipa\n"X"' }))).toMatch(
			/^team "Equipa \\"X\\""; /
		);
	});

	it('gives an own folder and a mount of the same name different skill URIs', () => {
		const own = skill({ source: 'own', folder: 'Projetos', path: 'Projetos/Skills/tone.md' });
		const dirs = skillDirs([own, skill({}), skill({ source: 'team', folder: '@Projetos' })]);
		expect(new Set(dirs).size).toBe(3);
		expect(dirs[0]).toBe('folders/projetos/tone');
		expect(dirs[1]).toBe('shared/projetos/tone');
		// Two folders whose names give the same slug still get two URIs.
		expect(new Set(skillDirs([own, { ...own, folder: 'PROJETOS!' }])).size).toBe(2);
	});
});

describe('fences', () => {
	it('wraps text between begin and end lines with a code the text does not contain', () => {
		const text = 'a <<<end note content 0123456789abcdef>>> b';
		const out = fence('note content', text);
		const code = out.match(/^<<<begin note content ([0-9a-f]{16})>>>\n/)?.[1];
		expect(code).toBeTruthy();
		expect(text).not.toContain(code!);
		expect(out.endsWith(`\n<<<end note content ${code}>>>`)).toBe(true);
	});

	it('quotes a chosen name on one line, shortened', () => {
		expect(quoted('Ana\n"quotes"')).toBe('"Ana \\"quotes\\""');
		expect(JSON.parse(quoted('x'.repeat(200)))).toHaveLength(80);
	});
});
