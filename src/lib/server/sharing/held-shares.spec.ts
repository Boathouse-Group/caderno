import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callTool } from '../../../../tests/helpers/mcp';
import { createNote } from '../../../../tests/helpers/notebook';
import { folderSharedWith } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { folder, note, share, shareFormerName } from '#lib/server/db/schema.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import { setFolderFlags } from '#lib/server/notes/service.ts';
import { startSession } from '#lib/server/notes/session.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { load } from '../../../routes/(notebook)/notes/[...path]/+page.server';
import { listMounts, placedShares } from './sharing';

/*
 * Ana shares `Obra` with Rui, who puts it in folders of the own notebook. Here: what changes of
 * the folder that holds it do, and what its assistants learn.
 */
let ana: string;
let rui: string;
let site: Scope;
let shareId: string;

const agent = (overrides: Partial<Scope> = {}): Scope => ({ ...site, agent: true, ...overrides });
const place = (parent: string | null, path = '@Obra') => ws.placeSharedFolder(site, path, parent);
const roots = async (scope = site) =>
	(await ws.listFolders(scope)).filter((f) => f.path === f.shared?.root).map((f) => f.path);
const textAt = async (path: string, scope = site) => (await ws.readNote(scope, path)).content;

async function sharedFolderId(): Promise<string> {
	const [row] = await db.select({ id: share.folderId }).from(share).where(eq(share.id, shareId));
	return row.id;
}

beforeEach(async () => {
	rui = await createUser('Rui');
	site = siteScope(rui);
	({ ownerId: ana, shareId } = await folderSharedWith(rui, 'Obra'));
	await ws.createFolder(site, 'Projetos/Casa');
});
afterEach(() => vi.restoreAllMocks());

describe('the names of shares', () => {
	it('are compared with the folders of the person in one read, however many there are', async () => {
		const FOLDERS = 400;
		await db
			.insert(folder)
			.values(Array.from({ length: FOLDERS }, (_, i) => ({ ownerId: rui, path: `Área ${i}` })));
		const ids = [shareId];
		for (const name of ['Jardim', 'Barco']) ids.push((await folderSharedWith(rui, name)).shareId);
		for (const name of ['Obra', 'Jardim', 'Barco']) await place('Projetos', `@${name}`);
		await db.insert(shareFormerName).values(
			ids.flatMap((id) =>
				Array.from({ length: 50 }, (_, n) => ({
					shareId: id,
					name: `Antigo ${n}`,
					replacedAt: new Date()
				}))
			)
		);
		const queries = vi.spyOn(db.$client, 'unsafe');
		await listMounts(rui);
		await placedShares(rui);
		const calls = queries.mock.calls.slice();
		queries.mockRestore();

		interface Plan {
			'Relation Name'?: string;
			'Actual Rows': number;
			'Actual Loops': number;
			'Rows Removed by Filter'?: number;
			Plans?: Plan[];
		}
		/** The rows of `folder` that a plan read. */
		const read = (p: Plan): number =>
			(p['Relation Name'] === 'folder'
				? (p['Actual Rows'] + (p['Rows Removed by Filter'] ?? 0)) * p['Actual Loops']
				: 0) + (p.Plans ?? []).reduce((sum, inner) => sum + read(inner), 0);
		for (const [query, values] of calls) {
			const [row] = await db.$client.unsafe(
				`explain (analyze, format json) ${query}`,
				values as never
			);
			const [{ Plan: plan }] = row['QUERY PLAN'] as [{ Plan: Plan }];
			// Each scan can read the folders of other people too, so the limit is on the repeats.
			const [{ n }] = await db
				.select({ n: db.$count(folder) })
				.from(folder)
				.limit(1);
			expect(read(plan), query).toBeLessThan(3 * Number(n));
		}
	});
});

describe('the reads of the shares', () => {
	const sharesRead = (queries: { mock: { calls: unknown[][] } }) =>
		queries.mock.calls.filter(([query]) => /from "share" /.test(String(query))).length;

	it('are one for a note page, whatever the note links to', async () => {
		await place('Projetos');
		const text = 'Ver [[Outra]], [[Nada/x]], [[Projetos/Obra/Plano]] e [[@Obra/Nada]].';
		await ws.writeNote(site, 'Projetos/Nota.md', text);
		for (const path of ['Projetos/Nota.md', 'Projetos/Obra/Plano.md']) {
			const queries = vi.spyOn(db.$client, 'unsafe');
			const data = (await load({
				params: { path },
				locals: { user: { id: rui } },
				cookies: { get: () => undefined },
				depends: () => undefined
			} as never)) as { note: { path: string; canChange: boolean } };
			expect(sharesRead(queries), path).toBe(1);
			expect(data.note).toMatchObject({ path, canChange: true });
			queries.mockRestore();
		}
	});

	it('are none for a note of the person that is there', async () => {
		// Not `writeNote`: what it starts after the write reads too.
		await createNote(rui, 'Projetos/Nota.md', 'minha');
		const queries = vi.spyOn(db.$client, 'unsafe');
		expect(await textAt('Projetos/Nota.md')).toBe('minha');
		// The marks of the folders, and the note.
		expect(queries.mock.calls).toHaveLength(2);
		expect(sharesRead(queries)).toBe(0);
	});
});

describe('the folder that holds a share', () => {
	it('is not renamed or moved to where the path of the share is too long', async () => {
		await place('Projetos/Casa');
		// `<name>/Casa` fits in the 512 characters and `<name>/Casa/Obra` does not.
		const name = `${'x'.repeat(250)}/${'y'.repeat(254)}`;
		await ws.createFolder(site, name.split('/')[0]);
		for (const scope of [site, agent()]) {
			await expect(ws.renameFolder(scope, 'Projetos', name)).rejects.toMatchObject({
				code: 'invalid_path',
				reason: 'too_long'
			});
		}
		expect(await roots()).toEqual(['Projetos/Casa/Obra']);
		await place(null, 'Projetos/Casa/Obra');
		expect((await ws.renameFolder(site, 'Projetos', name)).to).toBe(name);
	});

	it('is not deleted by a connection that sees the share only there', async () => {
		await place('Projetos/Casa');
		await ws.writeNote(site, 'Projetos/Casa/Lista.md', 'x');
		const limited = agent({ folderPaths: ['Projetos'], sharedFolderIds: [] });
		for (const recursive of [false, true]) {
			const r = await callTool(limited, 'delete_folder', { path: 'Projetos/Casa', recursive });
			expect(r).toEqual({
				isError: true,
				text: 'forbidden: "Projetos/Casa" holds "Projetos/Casa/Obra", a folder other people shared with the user. This connection sees that folder only there, so it cannot delete the folder around it. Nothing was changed. The user can do it on the site.'
			});
		}
		expect(await roots()).toEqual(['Projetos/Casa/Obra']);
		expect(await textAt('Projetos/Casa/Lista.md')).toBe('x');
		expect(await textAt('Projetos/Casa/Obra/Plano.md', limited)).toBe('x');
	});

	it('is deleted by a connection that was given the share, and the answer says where it is', async () => {
		await place('Projetos/Casa');
		await ws.writeNote(site, 'Projetos/Casa/Lista.md', 'x');
		const chosen = agent({ folderPaths: ['Projetos'], sharedFolderIds: [await sharedFolderId()] });
		const r = await callTool(chosen, 'delete_folder', { path: 'Projetos/Casa', recursive: true });
		expect(r.isError).toBe(false);
		expect(r.text).toMatch(
			/^Deleted the folder Projetos\/Casa\. Moved 1 note to the recycle bin:\n<<<begin note list (\w+)>>>\n- Projetos\/Casa\/Lista\.md\n<<<end note list \1>>>\nShared folders that were in it and are at the top of the notebook now:\n<<<begin folder list (\w+)>>>\n- @Obra\n<<<end folder list \2>>>$/
		);
		expect(await roots(chosen)).toEqual(['@Obra']);
	});

	it('names no share in the answer when it held none, and only those the connection sees', async () => {
		await place('Projetos/Casa');
		const { shareId: other, ownerId } = await folderSharedWith(rui, 'Jardim');
		await place('Projetos/Casa', '@Jardim');
		await setFolderFlags(ownerId, 'Jardim', { isPrivate: true });
		const r = await callTool(agent(), 'delete_folder', { path: 'Projetos/Casa', recursive: true });
		expect(r.text).toContain('- @Obra');
		expect(r.text).not.toContain('Jardim');
		expect((await db.select().from(share).where(eq(share.id, other)))[0].parentFolderId).toBeNull();
		const empty = await callTool(agent(), 'delete_folder', { path: 'Projetos' });
		expect(empty.text).toBe('Deleted the folder Projetos.');
	});

	it('tells the site which shares went back to the top', async () => {
		await place('Projetos/Casa');
		expect(await ws.deleteFolder(site, 'Projetos')).toEqual({
			path: 'Projetos',
			deleted: [],
			returned: ['@Obra']
		});
	});
});

describe('a change to a share that an assistant cannot make', () => {
	it('says that the folder around it is protected', async () => {
		await place('Projetos');
		await setFolderFlags(rui, 'Projetos', { isProtected: true });
		for (const [name, args] of [
			['write_note', { path: 'Projetos/Obra/Plano.md', content: 'y' }],
			['write_note', { path: '@Obra/Nova.md', content: 'y' }],
			['edit_note', { path: 'Projetos/Obra/Plano.md', operation: 'append', content: 'y' }],
			['delete_note', { path: 'Projetos/Obra/Plano.md' }]
		] as const) {
			const r = await callTool(agent(), name, args);
			expect(r.isError, name).toBe(true);
			expect(r.text, name).toMatch(
				/^read_only: "Projetos\/Obra\/(Plano|Nova)\.md" is in a protected folder: agents can read it but not change it/
			);
		}
		expect(await textAt('Projetos/Obra/Plano.md')).toBe('x');
	});

	it('says that a connection only reads when that is the reason', async () => {
		await place('Projetos');
		await setFolderFlags(rui, 'Projetos', { isProtected: true });
		await expect(
			ws.writeNote(agent({ canWrite: false }), 'Projetos/Obra/Plano.md', 'y')
		).rejects.toMatchObject({ message: 'This connection can only read notes', reason: 'access' });
	});
});

describe('write_note at the path of a placed share', () => {
	it('is refused for the share itself and for a note with its name, and writes inside it', async () => {
		await place('Projetos');
		const write = (path: string) =>
			callTool(agent(), 'write_note', { path, content: 'de um assistente' });
		expect(await write('Projetos/Obra')).toEqual({
			isError: true,
			text: expect.stringMatching(/^not_found: Note not found: "Projetos\/Obra"/) as string
		});
		expect(await write('Projetos/Obra.md')).toEqual({
			isError: true,
			text: expect.stringMatching(
				/^exists: A folder shared with this notebook is already at "Projetos\/Obra\.md"/
			) as string
		});
		const inside = await write('Projetos/Obra/Nova.md');
		expect(inside).toMatchObject({ isError: false });
		expect(inside.text).toContain('Projetos/Obra/Nova.md');
		expect(await textAt('Obra/Nova.md', siteScope(ana))).toBe('de um assistente');
		const own = await db
			.select({ path: note.path })
			.from(note)
			.where(and(eq(note.ownerId, rui)));
		expect(own).toEqual([]);
	});
});

describe('the links to a share in a private folder', () => {
	const links = async () => [
		await textAt('Projetos/Índice.md'),
		await textAt('Projetos/Índice.md', agent())
	];

	beforeEach(async () => {
		await ws.writeNote(site, 'Projetos/Índice.md', 'Ver [[@Obra/Plano|o plano]].');
		await ws.createFolder(site, 'Cofre/Fundo');
		await setFolderFlags(rui, 'Cofre', { isPrivate: true });
	});

	it.each(['Cofre', 'Cofre/Fundo'])('do not name the folder after a move to %s', async (to) => {
		await place('Projetos');
		expect(await textAt('Projetos/Índice.md')).toBe('Ver [[Projetos/Obra/Plano|o plano]].');
		await place(to, 'Projetos/Obra');
		for (const text of await links()) expect(text).toBe('Ver [[@Obra/Plano|o plano]].');
		const open = await ws.resolveLinks(site, 'Projetos/Índice.md', ['@Obra/Plano']);
		expect(open.get('@Obra/Plano')).toBe(`${to}/Obra/Plano.md`);
		const hidden = await ws.resolveLinks(agent(), 'Projetos/Índice.md', ['@Obra/Plano']);
		expect(hidden.get('@Obra/Plano')).toBeNull();
	});

	it('do not name it after the folder that holds the share moves there or gets a name', async () => {
		await place('Projetos/Casa');
		expect(await textAt('Projetos/Índice.md')).toContain('[[Projetos/Casa/Obra/Plano|');
		await ws.renameFolder(site, 'Projetos/Casa', 'Cofre/Casa');
		for (const text of await links()) expect(text).toBe('Ver [[@Obra/Plano|o plano]].');

		await ws.writeNote(site, 'Projetos/Índice.md', 'Ver [[Cofre/Casa/Obra/Plano]].');
		await ws.renameFolder(site, 'Cofre', 'Segredo');
		for (const text of await links()) expect(text).toBe('Ver [[@Obra/Plano]].');
	});

	it('name the place again when it is one that assistants see', async () => {
		await place('Cofre');
		await ws.writeNote(site, 'Projetos/Índice.md', 'Ver [[Cofre/Obra/Plano]].');
		await place('Projetos', 'Cofre/Obra');
		for (const text of await links()) expect(text).toBe('Ver [[Projetos/Obra/Plano]].');
	});
});

describe('a session in a folder that holds a share with many newer notes', () => {
	it('has the index and the playbook of the folder', async () => {
		await ws.writeNote(site, 'Projetos/Projetos.md', 'O índice');
		await ws.writeNote(site, 'Projetos/Playbook.md', 'Ler o índice');
		await db.insert(note).values(
			Array.from({ length: 301 }, (_, i) => ({
				ownerId: ana,
				path: `Obra/Nota ${i}.md`,
				content: 'x',
				updatedAt: new Date(Date.now() + 60_000 + i)
			}))
		);
		await place('Projetos');
		const s = await startSession(agent(), 'Projetos');
		expect(s.index).toMatchObject({ path: 'Projetos/Projetos.md', content: 'O índice' });
		expect(s.playbook).toBe('Projetos/Playbook.md');
		expect(s.recent).toHaveLength(15);
		const text = (await callTool(agent(), 'start_session', { topic: 'Projetos' })).text;
		expect(text).toContain('O índice');
		expect(text).not.toContain('has no index note');
	});
});
