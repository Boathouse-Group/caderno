import { and, desc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { note, noteVersion, user } from '#lib/server/db/schema.ts';
import { buildMcpServer, MOVE_LINKS_LEFT } from '#lib/server/mcp/server.ts';
import { restoreFromTrash } from './history';
import { NoteError, siteScope, type Scope } from './scope';
import * as service from './service';
import * as ws from './workspace';

let owner: string;

const agentOf = (userId: string, over: Partial<Scope> = {}): Scope => ({
	userId,
	connectionId: null,
	canWrite: true,
	folderPaths: null,
	agent: true,
	...over
});

async function emailOf(id: string): Promise<string> {
	return (await db.select({ e: user.email }).from(user).where(eq(user.id, id)))[0].e;
}

/** What the note page offers the reader for the note at `path`. */
async function notice(scope: Scope, path: string) {
	const { content } = await ws.readNote(scope, path);
	const targets = [...content.matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1]);
	const resolved = await ws.resolveLinks(scope, path, targets);
	return ws.movedLinks(scope, path, resolved);
}

async function contentOf(ownerId: string, path: string): Promise<string> {
	return (await service.readNote(siteScope(ownerId), path)).content;
}

async function lastVersion(ownerId: string, path: string) {
	const [row] = await db
		.select({ id: note.id })
		.from(note)
		.where(and(eq(note.ownerId, ownerId), eq(note.path, path)));
	const [v] = await db
		.select()
		.from(noteVersion)
		.where(eq(noteVersion.noteId, row.id))
		.orderBy(desc(noteVersion.version))
		.limit(1);
	return v;
}

beforeEach(async () => {
	owner = await createUser('Ana');
	const site = siteScope(owner);
	await service.writeNote(site, 'Projetos/Plano.md', 'o plano');
	await service.writeNote(site, 'Projetos/Resumo.md', 'Ver [[Plano]].');
	await service.writeNote(
		site,
		'Pessoal/Diário.md',
		'Hoje: [[Projetos/Plano]], [[Plano|o plano]] e [[Nada]].'
	);
	await service.writeNote(site, 'Pessoal/Outro.md', 'Também [[Projetos/Plano#Metas]].');
	// A limited agent renames the note: only the notes in its folder follow.
	const limited = agentOf(owner, { folderPaths: ['Projetos'], sharedFolderIds: [] });
	const r = await service.moveNote(limited, 'Projetos/Plano.md', 'Projetos/Plano final.md');
	expect(r.updatedLinks).toEqual(['Projetos/Resumo.md']);
});

describe('links left by a limited move', () => {
	it('leaves the links in notes outside the agent’s folders as they were', async () => {
		expect(await contentOf(owner, 'Projetos/Resumo.md')).toBe('Ver [[Projetos/Plano final]].');
		expect(await contentOf(owner, 'Pessoal/Diário.md')).toBe(
			'Hoje: [[Projetos/Plano]], [[Plano|o plano]] e [[Nada]].'
		);
	});

	it('shows the owner where each moved link leads now, and not a link that never existed', async () => {
		expect(await notice(siteScope(owner), 'Pessoal/Diário.md')).toEqual([
			{ target: 'Projetos/Plano', path: 'Projetos/Plano final.md' },
			{ target: 'Plano', path: 'Projetos/Plano final.md' }
		]);
	});

	it('shows nothing when the reader cannot open the moved note', async () => {
		const elsewhere = agentOf(owner, { folderPaths: ['Pessoal'], sharedFolderIds: [] });
		expect(await notice(elsewhere, 'Pessoal/Diário.md')).toEqual([]);
		await service.moveNote(
			agentOf(owner, { folderPaths: ['Projetos', 'Segredo'], sharedFolderIds: [] }),
			'Projetos/Plano final.md',
			'Segredo/Plano final.md'
		);
		await service.setFolderFlags(owner, 'Segredo', { isPrivate: true });
		expect(await notice(siteScope(owner), 'Pessoal/Diário.md')).toHaveLength(2);
		expect(await notice(agentOf(owner), 'Pessoal/Diário.md')).toEqual([]);
	});

	it('shows nothing for a note in the recycle bin, nor for a target that never existed', async () => {
		await service.writeNote(siteScope(owner), 'Pessoal/Só.md', '[[Nada]] [[Pessoal/Nada]]');
		expect(await notice(siteScope(owner), 'Pessoal/Só.md')).toEqual([]);
		await service.deleteNote(siteScope(owner), 'Projetos/Plano final.md');
		expect(await notice(siteScope(owner), 'Pessoal/Diário.md')).toEqual([]);
	});

	it('counts the new name a restore from the recycle bin gave', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Pessoal/Lista.md', 'a');
		const [{ id }] = await db
			.select({ id: note.id })
			.from(note)
			.where(and(eq(note.ownerId, owner), eq(note.path, 'Pessoal/Lista.md')));
		await service.deleteNote(site, 'Pessoal/Lista.md');
		await service.writeNote(site, 'Pessoal/Lista.md', 'b');
		expect(await restoreFromTrash(owner, id)).toEqual({ path: 'Pessoal/Lista (restored).md' });
		await service.writeNote(site, 'Projetos/Ver.md', '[[Pessoal/Lista (restored)]]');
		await service.moveNote(
			agentOf(owner, { folderPaths: ['Pessoal'], sharedFolderIds: [] }),
			'Pessoal/Lista (restored).md',
			'Pessoal/Lista antiga.md'
		);
		expect(await notice(site, 'Projetos/Ver.md')).toEqual([
			{ target: 'Pessoal/Lista (restored)', path: 'Pessoal/Lista antiga.md' }
		]);
	});

	it('costs nothing for a note whose links all open', async () => {
		const resolved = await ws.resolveLinks(siteScope(owner), 'Projetos/Resumo.md', ['Plano final']);
		expect(await ws.movedLinks(siteScope(owner), 'Projetos/Resumo.md', resolved)).toEqual([]);
	});
});

describe('fixing the links of one note', () => {
	it('rewrites only that note, and records the change as made on the site', async () => {
		const r = await ws.repairMovedLinks(siteScope(owner), 'Pessoal/Diário.md');
		expect(r).toMatchObject({ path: 'Pessoal/Diário.md', fixed: 2 });
		expect(await contentOf(owner, 'Pessoal/Diário.md')).toBe(
			'Hoje: [[Projetos/Plano final]], [[Plano final|o plano]] e [[Nada]].'
		);
		// The other note with a link to the old place keeps it until it is fixed itself.
		expect(await contentOf(owner, 'Pessoal/Outro.md')).toBe('Também [[Projetos/Plano#Metas]].');
		expect(await notice(siteScope(owner), 'Pessoal/Diário.md')).toEqual([]);
		expect(await lastVersion(owner, 'Pessoal/Diário.md')).toMatchObject({
			kind: 'update',
			version: r.version,
			actorUserId: owner,
			connectionId: null
		});
	});

	it('keeps headings and changes nothing when no link moved', async () => {
		await ws.repairMovedLinks(siteScope(owner), 'Pessoal/Outro.md');
		expect(await contentOf(owner, 'Pessoal/Outro.md')).toBe(
			'Também [[Projetos/Plano final#Metas]].'
		);
		const before = await lastVersion(owner, 'Projetos/Resumo.md');
		expect(await ws.repairMovedLinks(siteScope(owner), 'Projetos/Resumo.md')).toMatchObject({
			fixed: 0,
			version: before.version
		});
	});

	it('leaves a bare name that opens another note alone', async () => {
		await service.writeNote(siteScope(owner), 'Arquivo/Plano.md', 'outro plano');
		await service.writeNote(siteScope(owner), 'Pessoal/Misto.md', '[[Plano]] [[Projetos/Plano]]');
		expect(await notice(siteScope(owner), 'Pessoal/Misto.md')).toEqual([
			{ target: 'Projetos/Plano', path: 'Projetos/Plano final.md' }
		]);
		await ws.repairMovedLinks(siteScope(owner), 'Pessoal/Misto.md');
		expect(await contentOf(owner, 'Pessoal/Misto.md')).toBe('[[Plano]] [[Projetos/Plano final]]');
	});
});

describe('in a shared folder', () => {
	let friend: string;
	let reader: string;

	beforeEach(async () => {
		friend = await createUser('Rui');
		reader = await createUser('Eva');
		const site = siteScope(owner);
		await service.writeNote(site, 'Partilha/Notas/A.md', 'a');
		await service.writeNote(site, 'Fora/X.md', 'x');
		await service.writeNote(site, 'Partilha/Índice.md', '[[Partilha/Notas/A]] [[Fora/X]]');
		await service.writeNote(site, 'Partilha/Fechada.md', '[[Partilha/Notas/A]]');
		await service.setNoteProtected(owner, 'Partilha/Fechada.md', true);
		await service.moveNote(
			agentOf(owner, { folderPaths: ['Partilha/Notas'], sharedFolderIds: [] }),
			'Partilha/Notas/A.md',
			'Partilha/Notas/B.md'
		);
		await service.moveNote(agentOf(owner, { folderPaths: ['Fora'] }), 'Fora/X.md', 'Fora/Y.md');
		const [folderId] = await service.folderIdsByPath(owner, ['Partilha']);
		await shareAccepted({
			ownerId: owner,
			folderId,
			email: await emailOf(friend),
			access: 'write'
		});
		await shareAccepted({ ownerId: owner, folderId, email: await emailOf(reader), access: 'read' });
	});

	it('shows a recipient the moved notes inside the share only, and lets them fix the note', async () => {
		const scope = siteScope(friend);
		expect(await notice(scope, '@Partilha/Índice.md')).toEqual([
			{ target: 'Partilha/Notas/A', path: '@Partilha/Notas/B.md' }
		]);
		expect(await ws.canChangeNote(scope, '@Partilha/Índice.md')).toBe(true);
		const r = await ws.repairMovedLinks(scope, '@Partilha/Índice.md');
		expect(r).toMatchObject({ path: '@Partilha/Índice.md', fixed: 1 });
		expect(await contentOf(owner, 'Partilha/Índice.md')).toBe('[[Partilha/Notas/B]] [[Fora/X]]');
		expect(await lastVersion(owner, 'Partilha/Índice.md')).toMatchObject({
			kind: 'update',
			actorUserId: friend,
			connectionId: null
		});
	});

	it('never tells a recipient where a note was outside the share or in a private folder', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Privado/Salários 2027.md', 'números');
		await service.setFolderFlags(owner, 'Privado', { isPrivate: true });
		await service.writeNote(site, 'Partilha/Fundo/Plano interno.md', 'interno');
		await service.setFolderFlags(owner, 'Partilha/Fundo', { isPrivate: true });
		await service.writeNote(site, 'Fora/Velha.md', 'velha');
		await service.moveNote(site, 'Privado/Salários 2027.md', 'Partilha/Nota.md');
		await service.moveNote(site, 'Partilha/Fundo/Plano interno.md', 'Partilha/Plano.md');
		await service.moveNote(site, 'Fora/Velha.md', 'Partilha/Nova.md');
		const text =
			'[[Privado/Salários 2027]] [[Salários 2027]] [[Partilha/Fundo/Plano interno]] [[Plano interno]] [[Fora/Velha]] [[Velha]]';
		await ws.writeNote(siteScope(friend), '@Partilha/Ligações.md', text);

		expect(await notice(siteScope(friend), '@Partilha/Ligações.md')).toEqual([]);
		expect(await ws.repairMovedLinks(siteScope(friend), '@Partilha/Ligações.md')).toMatchObject({
			fixed: 0
		});
		expect(await contentOf(owner, 'Partilha/Ligações.md')).toBe(text);
		// The owner, who could open every earlier place, still gets the notice.
		expect(await notice(site, 'Partilha/Ligações.md')).toHaveLength(6);
	});

	it('never offers or rewrites a link inside the share that opens a note of the owner elsewhere', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Fora/Agenda.md', 'a agenda do dono');
		await service.writeNote(site, 'Partilha/Agenda.md', 'a agenda partilhada');
		await ws.moveNote(siteScope(friend), '@Partilha/Agenda.md', '@Partilha/Agenda v2.md');
		await service.writeNote(site, 'Partilha/Ligação.md', '[[Agenda]] [[Partilha/Agenda]]');

		expect((await ws.resolveLinks(site, 'Partilha/Ligação.md', ['Agenda'])).get('Agenda')).toBe(
			'Fora/Agenda.md'
		);
		expect(await notice(siteScope(friend), '@Partilha/Ligação.md')).toEqual([
			{ target: 'Partilha/Agenda', path: '@Partilha/Agenda v2.md' }
		]);
		await ws.repairMovedLinks(siteScope(friend), '@Partilha/Ligação.md');
		expect(await contentOf(owner, 'Partilha/Ligação.md')).toBe('[[Agenda]] [[Partilha/Agenda v2]]');
	});

	it('shows the notice without the fix in a protected note or a read-only share', async () => {
		expect(await notice(siteScope(friend), '@Partilha/Fechada.md')).toHaveLength(1);
		expect(await ws.canChangeNote(siteScope(friend), '@Partilha/Fechada.md')).toBe(false);
		await expect(
			ws.repairMovedLinks(siteScope(friend), '@Partilha/Fechada.md')
		).rejects.toBeInstanceOf(NoteError);

		expect(await notice(siteScope(reader), '@Partilha/Índice.md')).toHaveLength(1);
		expect(await ws.canChangeNote(siteScope(reader), '@Partilha/Índice.md')).toBe(false);
		await expect(
			ws.repairMovedLinks(siteScope(reader), '@Partilha/Índice.md')
		).rejects.toMatchObject({ code: 'read_only' });
		expect(await contentOf(owner, 'Partilha/Fechada.md')).toBe('[[Partilha/Notas/A]]');
		expect(await contentOf(owner, 'Partilha/Índice.md')).toBe('[[Partilha/Notas/A]] [[Fora/X]]');
	});
});

describe('a bare name that would open another note', () => {
	beforeEach(async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'A/Old.md', 'old');
		// Sorts before B/New.md, so a bare [[New]] would open it.
		await service.writeNote(site, 'Archive/New.md', 'another note');
	});

	it('is fixed to the path of the moved note', async () => {
		await service.writeNote(
			siteScope(owner),
			'Pessoal/Ref.md',
			'[[Old]] and [[Old#Top|the old one]]'
		);
		await service.moveNote(
			agentOf(owner, { folderPaths: ['A', 'B'], sharedFolderIds: [] }),
			'A/Old.md',
			'B/New.md'
		);
		expect(await notice(siteScope(owner), 'Pessoal/Ref.md')).toEqual([
			{ target: 'Old', path: 'B/New.md' }
		]);
		await ws.repairMovedLinks(siteScope(owner), 'Pessoal/Ref.md');
		expect(await contentOf(owner, 'Pessoal/Ref.md')).toBe(
			'[[B/New]] and [[B/New#Top|the old one]]'
		);
	});

	it('is rewritten to the path by a move, and stays a bare name where it opens the note', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Pessoal/Ref.md', '[[Old]] [[A/Old]]');
		await service.moveNote(site, 'A/Old.md', 'B/New.md');
		expect(await contentOf(owner, 'Pessoal/Ref.md')).toBe('[[B/New]] [[B/New]]');

		await service.writeNote(site, 'C/Other.md', 'other');
		await service.writeNote(site, 'Zeta/Final.md', 'a later note of the same name');
		await service.writeNote(site, 'Pessoal/Ref 2.md', '[[Other]]');
		await service.moveNote(site, 'C/Other.md', 'C/Final.md');
		expect(await contentOf(owner, 'Pessoal/Ref 2.md')).toBe('[[Final]]');
	});
});

describe('a bare name rewritten in a share or by an agent', () => {
	let friend: string;

	beforeEach(async () => {
		friend = await createUser('Rui');
		const site = siteScope(owner);
		await service.writeNote(site, 'Partilha/Plano.md', 'o plano partilhado');
		// For the owner, a bare [[Plano final]] would open this note, which sorts first.
		await service.writeNote(site, 'Arquivo/Plano final.md', 'outro plano');
		const [folderId] = await service.folderIdsByPath(owner, ['Partilha']);
		await shareAccepted({
			ownerId: owner,
			folderId,
			email: await emailOf(friend),
			access: 'write'
		});
	});

	it('becomes the path when a recipient moves the note', async () => {
		const site = siteScope(owner);
		await service.writeNote(site, 'Partilha/Ref.md', '[[Plano]]');
		await ws.moveNote(siteScope(friend), '@Partilha/Plano.md', '@Partilha/Plano final.md');
		expect(await contentOf(owner, 'Partilha/Ref.md')).toBe('[[Partilha/Plano final]]');
		expect(
			(await ws.resolveLinks(site, 'Partilha/Ref.md', ['Partilha/Plano final'])).get(
				'Partilha/Plano final'
			)
		).toBe('Partilha/Plano final.md');
	});

	it('becomes the path when a recipient fixes the link', async () => {
		await ws.moveNote(siteScope(friend), '@Partilha/Plano.md', '@Partilha/Plano final.md');
		await service.writeNote(siteScope(owner), 'Partilha/Ref.md', '[[Plano]]');
		expect(await notice(siteScope(friend), '@Partilha/Ref.md')).toEqual([
			{ target: 'Plano', path: '@Partilha/Plano final.md' }
		]);
		await ws.repairMovedLinks(siteScope(friend), '@Partilha/Ref.md');
		expect(await contentOf(owner, 'Partilha/Ref.md')).toBe('[[Partilha/Plano final]]');
	});

	it('becomes the path when an agent moves the note, a private note of that name present', async () => {
		await service.setFolderFlags(owner, 'Arquivo', { isPrivate: true });
		await service.writeNote(siteScope(owner), 'Partilha/Ref.md', '[[Plano]]');
		await service.moveNote(agentOf(owner), 'Partilha/Plano.md', 'Partilha/Plano final.md');
		expect(await contentOf(owner, 'Partilha/Ref.md')).toBe('[[Partilha/Plano final]]');
	});
});

describe('move_note', () => {
	async function moveByAgent(scope: Scope, from: string, to: string) {
		const server = buildMcpServer(scope, []);
		const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
		await server.connect(serverSide);
		const client = new Client({ name: 'moved-links-test', version: '1.0.0' });
		await client.connect(clientSide);
		try {
			const tools = await client.listTools();
			const result = await client.callTool({ name: 'move_note', arguments: { from, to } });
			const [first] = result.content as { type: string; text: string }[];
			return {
				text: first.text,
				description: tools.tools.find((t) => t.name === 'move_note')?.description
			};
		} finally {
			await client.close();
			await server.close();
		}
	}

	it('ends every reply with the same line, whatever the other notes hold', async () => {
		const limited = agentOf(owner, { folderPaths: ['Projetos'], sharedFolderIds: [] });
		const withLinks = await moveByAgent(limited, 'Projetos/Plano final.md', 'Projetos/Plano 2.md');
		expect(withLinks.text).toBe(
			`Moved Projetos/Plano final.md to Projetos/Plano 2.md. Links updated in: Projetos/Resumo.md. ${MOVE_LINKS_LEFT}`
		);
		const alone = await moveByAgent(agentOf(owner), 'Pessoal/Outro.md', 'Pessoal/Outra.md');
		expect(alone.text).toBe(`Moved Pessoal/Outro.md to Pessoal/Outra.md. ${MOVE_LINKS_LEFT}`);
		expect(MOVE_LINKS_LEFT).toBe(
			'Links in notes this connection cannot change were left as they were. The person can fix them on the site.'
		);
		expect(alone.description).toContain('updated in the notes this connection can change');
	});
});
