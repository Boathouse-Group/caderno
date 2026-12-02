import { isHttpError, isRedirect } from '@sveltejs/kit';
import { stringify } from 'devalue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { renderNote } from '#lib/markdown/render.ts';
import { contextOptions } from '#lib/markdown/render-data.ts';
import type { NoteRender } from '#lib/server/notes/note-html.ts';
import { workerPool } from '#lib/server/render/note-render.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import {
	baseCopyContent,
	baseCopyPath,
	baseSkills,
	getSkill,
	listSkills
} from '#lib/server/skills/skills.ts';
import { load as layoutLoad } from './+layout.server';
import { actions as folderActions, load as folderLoad } from './folder/[...path]/+page.server';
import { actions as noteActions, load as noteLoad } from './notes/[...path]/+page.server';
import { load as skillLoad } from './skills/[name]/+page.server';
import { GET as oldSkillsPage } from '../settings/skills/+server';
import { GET as oldSkillEditor } from '../settings/skills/[name]/+server';

/*
 * The root Skills folder of the notes tree: the built-in skills, served from the shipped files
 * and never written as notes, beside the person's own skills, one entry per name.
 */

const NAMES = baseSkills.map((s) => s.name);
const COPY = baseCopyPath('note-conventions');

let me: string;
let site: Scope;

beforeEach(async () => {
	me = await createUser('Ana');
	site = siteScope(me);
});

afterEach(() => {
	vi.restoreAllMocks();
});

/** Where the call redirected to, the HTTP error it threw, or what it returned. */
async function outcome(
	call: () => unknown
): Promise<{ to: string; status: number } | { error: number } | { result: unknown }> {
	try {
		return { result: await call() };
	} catch (err) {
		if (isRedirect(err)) return { to: err.location, status: err.status };
		if (isHttpError(err)) return { error: err.status };
		throw err;
	}
}

const pageEvent = (params: Record<string, string>, url = 'http://localhost/') =>
	({
		params,
		url: new URL(url),
		locals: { user: { id: me } },
		cookies: { get: () => undefined },
		depends: () => {}
	}) as never;

function post(url: string, params: Record<string, string>, body: Record<string, string> = {}) {
	const request = new Request(url, {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(body)
	});
	return { request, params, url: new URL(url), locals: { user: { id: me } } } as never;
}

const layout = async () => (await layoutLoad(pageEvent({}))) as { builtInSkills: string[] };

/** A copy of a built-in skill with one change, as the editor writes it. */
const changedCopy = () => `${baseCopyContent('note-conventions')!}\nWrite dates in full.\n`;

describe('the Skills folder in the notes tree', () => {
	it('lists every built-in skill for a new account and writes no note for them', async () => {
		expect((await layout()).builtInSkills).toEqual(NAMES);
		const folder = (await folderLoad(pageEvent({ path: 'Skills' }))) as {
			skills: { builtIn: { name: string }[] };
			notes: unknown[];
			own: unknown;
			canChange: boolean;
			newSkill: unknown;
		};
		expect(folder.skills.builtIn.map((s) => s.name)).toEqual(NAMES);
		expect([folder.notes, folder.own, folder.canChange]).toEqual([[], null, false]);
		expect(folder.newSkill).not.toBeNull();
		expect(await service.listNotes(site)).toEqual([]);
	});

	it('shows the copy in place of the built-in skill: one entry per name', async () => {
		await service.writeNote(site, COPY, changedCopy());
		expect((await layout()).builtInSkills).toEqual(NAMES.filter((n) => n !== 'note-conventions'));
		const folder = (await folderLoad(pageEvent({ path: 'Skills' }))) as {
			skills: { builtIn: { name: string }[]; copies: Record<string, unknown> };
		};
		expect(folder.skills.builtIn.map((s) => s.name)).not.toContain('note-conventions');
		expect(folder.skills.copies).toEqual({
			[COPY]: { name: 'note-conventions', newerDefault: false }
		});
	});

	it('keeps other folders as they were: no built-in skills, and a missing folder is not found', async () => {
		await service.writeNote(site, 'Projetos/Plano.md', 'o plano');
		const folder = (await folderLoad(pageEvent({ path: 'Projetos' }))) as {
			skills: unknown;
			newSkill: unknown;
		};
		expect([folder.skills, folder.newSkill]).toEqual([null, null]);
		expect(await outcome(() => folderLoad(pageEvent({ path: 'Nada' })))).toEqual({ error: 404 });
	});
});

describe('creating a skill from a skills folder', () => {
	const create = (folder: string, title: string, description = 'Quando escrevo relatórios.') =>
		outcome(() =>
			folderActions.createSkill(
				post(
					`http://localhost/folder/${folder}?/createSkill`,
					{ path: folder },
					{ title, description }
				)
			)
		);

	it('creates a general skill in the root folder before the folder exists', async () => {
		expect(await create('Skills', 'Relatórios')).toEqual({
			to: '/notes/Skills/Relat%C3%B3rios.md',
			status: 303
		});
		const note = await service.readNote(site, 'Skills/Relatórios.md');
		expect(note.content).toContain('name: relatorios\ndescription: "Quando escrevo relatórios."');
		const skill = await getSkill(site, 'relatorios');
		expect([skill.kind, skill.source]).toEqual(['user', 'own']);
	});

	it("creates a folder's skill in that folder's Skills", async () => {
		await service.writeNote(site, 'Projetos/Skills/regras.md', 'Valores em euros.');
		expect(await create('Projetos/Skills', 'Orçamentos')).toMatchObject({ status: 303 });
		const skill = (await listSkills(site)).find((s) => s.name === 'orcamentos');
		expect([skill?.kind, skill?.folder]).toEqual(['folder', 'Projetos']);
	});

	it('refuses a taken name and a folder that is not a skills folder', async () => {
		await create('Skills', 'Relatórios');
		const taken = (await create('Skills', 'Relatórios')) as {
			result: { status: number; data: { form: { errors: { title?: string[] } } } };
		};
		expect(taken.result.status).toBe(400);
		expect(taken.result.data.form.errors.title).toEqual(['conflict']);
		expect(await create('Projetos', 'Outra')).toEqual({ error: 404 });
	});

	it('refuses a name with a path separator, which would make a note in a subfolder', async () => {
		for (const title of ['Relatórios/Mensais', 'Relatórios\\Mensais']) {
			const refused = (await create('Skills', title)) as {
				result: { status: number; data: { form: { errors: { title?: string[] } } } };
			};
			expect(refused.result.status).toBe(400);
			expect(refused.result.data.form.errors.title).toHaveLength(1);
		}
		expect(await service.listNotes(site)).toEqual([]);
	});
});

describe('a built-in skill and its copy', () => {
	it('opens a built-in skill read only, from the shipped text', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		const page = (await skillLoad(pageEvent({ name: 'note-conventions' }))) as {
			content: string;
			render: NoteRender | null;
			copyPath: string | null;
		};
		expect(page.copyPath).toBeNull();
		// The browser renders the shipped text (decision 0151): the page sends no HTML and runs
		// no job in the server's pool.
		expect(page).not.toHaveProperty('html');
		expect(run).not.toHaveBeenCalled();
		const skill = baseSkills.find((s) => s.name === 'note-conventions');
		expect(page.content).toBe(skill?.body);
		expect(page.render?.context.notes.size).toBe(0);
		expect(stringify(page)).not.toMatch(/<(p|a|h2|div|span)[\s>]/);
		const html = renderNote(page.content, {
			...contextOptions(page.render!.context),
			...page.render!.words
		});
		expect(html).toContain('primary note');
		expect(await service.listNotes(site)).toEqual([]);
		expect(await outcome(() => skillLoad(pageEvent({ name: 'nada' })))).toEqual({ error: 404 });
	});

	it('marks the copy on its note page and sends it back to the default', async () => {
		await service.writeNote(site, COPY, changedCopy());
		const note = (await noteLoad(pageEvent({ path: COPY }))) as {
			note: { builtInCopy: unknown };
		};
		expect(note.note.builtInCopy).toEqual({ name: 'note-conventions', newerDefault: false });
		expect((await skillLoad(pageEvent({ name: 'note-conventions' }))) as object).toMatchObject({
			copyPath: COPY
		});

		const reset = await outcome(() =>
			noteActions.resetDefault(post(`http://localhost/notes/${COPY}?/resetDefault`, { path: COPY }))
		);
		expect(reset).toEqual({ to: '/skills/note-conventions?reset', status: 303 });
		expect((await getSkill(site, 'note-conventions')).source).toBe('base');
		expect((await layout()).builtInSkills).toContain('note-conventions');
	});

	it('marks no other note, and refuses to send one back to a default', async () => {
		await service.writeNote(site, 'Skills/tom.md', 'Sê breve.');
		await service.writeNote(site, 'Projetos/Skills/note-conventions.md', 'Regras do projeto.');
		for (const path of ['Skills/tom.md', 'Projetos/Skills/note-conventions.md']) {
			const note = (await noteLoad(pageEvent({ path }))) as { note: { builtInCopy: unknown } };
			expect(note.note.builtInCopy).toBeNull();
		}
		expect(
			await outcome(() =>
				noteActions.resetDefault(
					post('http://localhost/notes/Skills/tom.md', { path: 'Skills/tom.md' })
				)
			)
		).toEqual({ error: 404 });
		expect((await service.readNote(site, 'Skills/tom.md')).content).toBe('Sê breve.');
	});
});

describe('the old addresses of the skills settings', () => {
	it('go to the Skills folder and to the editor in the notebook view', async () => {
		expect(await outcome(() => oldSkillsPage({} as never))).toEqual({
			to: '/folder/Skills',
			status: 308
		});
		expect(
			await outcome(() => oldSkillEditor({ params: { name: 'note-conventions' } } as never))
		).toEqual({ to: '/skills/note-conventions/edit', status: 308 });
	});
});
