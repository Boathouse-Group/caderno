import { and, desc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { note, noteVersion, user } from '#lib/server/db/schema.ts';
import { buildMcpServer, MOVE_LINKS_LEFT } from '#lib/server/mcp/server.ts';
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
		expect(await contentOf(owner, 'Projetos/Resumo.md')).toBe('Ver [[Plano final]].');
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
