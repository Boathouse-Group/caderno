import { beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { LARGE_NOTE_BYTES } from '#lib/notes/limits.ts';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { accountLocale, setEmailLocale } from '#lib/server/emails/engine.ts';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import * as service from '#lib/server/notes/service.ts';
import { acceptInvitation, createTeam, inviteMember, teamFor } from '#lib/server/teams/teams.ts';
import { buildMcpServer } from './server';

vi.mock('#lib/server/emails/engine.ts', async (original) => {
	const engine = await original<typeof import('#lib/server/emails/engine.ts')>();
	return { ...engine, accountLocale: vi.fn(engine.accountLocale) };
});

const EN = (kb: number) =>
	`This note has ${kb} KB of text, which is large. Propose to the person to split it into smaller notes.`;
const PT = (kb: number) =>
	`Esta nota tem ${kb} KB de texto, o que é muito. Propõe à pessoa dividi-la em notas mais pequenas.`;

let userId: string;

const agent = (id: string): Scope => ({
	userId: id,
	connectionId: null,
	canWrite: true,
	folderPaths: null,
	agent: true
});

async function call(id: string, name: string, args: Record<string, unknown>) {
	const server = buildMcpServer(agent(id), []);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'large-note-test', version: '1.0.0' });
	await client.connect(clientSide);
	try {
		const r = await client.callTool({ name, arguments: args });
		return {
			text: (r.content as { text: string }[])[0].text,
			structured: r.structuredContent as Record<string, unknown>,
			isError: r.isError === true
		};
	} finally {
		await client.close();
		await server.close();
	}
}

/** A note of exactly `bytes` bytes with a `## Log` section, with letters of two bytes. */
function note(bytes: number): string {
	const head = '# Big\n\n## Log\n\n';
	const line = `${'é'.repeat(20)}\n`;
	const lines = line.repeat(Math.floor((bytes - head.length) / Buffer.byteLength(line)));
	return head + lines + 'x'.repeat(bytes - Buffer.byteLength(head + lines));
}

beforeEach(async () => {
	userId = await createUser();
	await setEmailLocale(userId, 'en');
	vi.mocked(accountLocale).mockClear();
});

describe('the line about a large note', () => {
	it('is in the answer of write_note above 64 KB, for a new note and a replaced one', async () => {
		const content = note(LARGE_NOTE_BYTES + 1);
		for (const [version, verb] of [
			[1, 'Created'],
			[2, 'Updated']
		]) {
			const r = await call(userId, 'write_note', { path: 'Big.md', content });
			expect(r.text).toBe(`${verb} Big.md (version ${version})\n${EN(65)}`);
			expect(r.structured).toEqual({
				path: 'Big.md',
				version,
				created: version === 1,
				usage: null,
				largeNote: EN(65),
				text: r.text
			});
		}
	});

	it('is in the answer of edit_note when the stored note is above 64 KB', async () => {
		await service.writeNote(siteScope(userId), 'Big.md', note(LARGE_NOTE_BYTES - 10));
		const small = await call(userId, 'edit_note', { path: 'Big.md', content: 'a' });
		expect(small.text).toBe('Updated Big.md (version 2)');
		expect(small.structured.largeNote).toBeNull();

		const whole = await call(userId, 'edit_note', { path: 'Big.md', content: 'b'.repeat(100) });
		expect(whole.text).toBe(`Updated Big.md (version 3)\n${EN(65)}`);
		expect(whole.structured).toMatchObject({ largeNote: EN(65), text: whole.text });

		const section = await call(userId, 'edit_note', {
			path: 'Big.md',
			section: 'Log',
			content: 'c'.repeat(5 * 1024)
		});
		expect(section.text).toBe(`Updated Big.md (version 4)\n${EN(70)}`);
	});

	it('is absent at 64 KB, with no query for the language', async () => {
		const r = await call(userId, 'write_note', { path: 'Big.md', content: note(LARGE_NOTE_BYTES) });
		expect(r.text).toBe('Created Big.md (version 1)');
		expect(r.structured.largeNote).toBeNull();
		expect(accountLocale).not.toHaveBeenCalled();
	});

	it('comes in the language of the account', async () => {
		await setEmailLocale(userId, 'pt-pt');
		const r = await call(userId, 'write_note', { path: 'Big.md', content: note(100 * 1024) });
		expect(r.text).toBe(`Created Big.md (version 1)\n${PT(100)}`);
	});

	it("comes for a note in a shared folder too, in the writer's language", async () => {
		const ownerId = await createUser('Ana');
		await setEmailLocale(ownerId, 'pt-pt');
		await service.writeNote(siteScope(ownerId), 'Obra/Plano.md', 'x');
		const [folderId] = await service.folderIdsByPath(ownerId, ['Obra']);
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, userId));
		const { share } = await shareAccepted({ ownerId, folderId, email, access: 'write' });
		const path = `@${share.mountName}/Plano.md`;
		const content = note(LARGE_NOTE_BYTES + 1);
		const written = await call(userId, 'write_note', { path, content });
		expect(written.text).toBe(`Updated ${path} (version 2)\n${EN(65)}`);
		const edited = await call(userId, 'edit_note', { path, content: 'More.' });
		expect(edited.text).toBe(`Updated ${path} (version 3)\n${EN(65)}`);
	});

	it("comes for a note in a team space too, in the member's language", async () => {
		const adminId = await createUser('Ana');
		await setEmailLocale(adminId, 'pt-pt');
		await createTeam({
			creatorId: adminId,
			name: `Equipa ${Math.random().toString(36).slice(2, 7)}`,
			trial: true
		});
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, userId));
		const { invitation } = await inviteMember(adminId, email);
		await acceptInvitation(userId, invitation.id);
		const path = `@${(await teamFor(adminId))!.mount}/Plano.md`;
		const content = note(LARGE_NOTE_BYTES + 1);
		const written = await call(userId, 'write_note', { path, content });
		expect(written.text).toBe(`Created ${path} (version 1)\n${EN(65)}`);
		expect(written.structured).toMatchObject({ largeNote: EN(65), text: written.text });
		const edited = await call(userId, 'edit_note', { path, content: 'More.' });
		expect(edited.text).toBe(`Updated ${path} (version 2)\n${EN(65)}`);
	});

	it('is left out when the language cannot be read: the note is stored', async () => {
		vi.mocked(accountLocale).mockRejectedValueOnce(new Error('no database'));
		const content = note(100 * 1024);
		const r = await call(userId, 'write_note', { path: 'Big.md', content });
		expect(r).toMatchObject({ isError: false, text: 'Created Big.md (version 1)' });
		expect(r.structured.largeNote).toBeNull();
		expect((await service.readNote(siteScope(userId), 'Big.md')).content).toBe(content);
	});
});
