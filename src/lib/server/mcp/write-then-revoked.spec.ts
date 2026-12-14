import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callTool } from '../../../../tests/helpers/mcp';
import { createConnection } from '../../../../tests/helpers/notebook';
import { folderSharedWith } from '../../../../tests/helpers/sharing';
import { createUser } from '../../../../tests/helpers/users';
import { siteScope, type Scope } from '#lib/server/notes/scope.ts';
import { readNote } from '#lib/server/notes/service.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { markFirstAgentNote } from '#lib/server/onboarding/milestones.ts';
import { revokeShare } from '#lib/server/sharing/sharing.ts';

const afterWrite = vi.hoisted(() => ({ run: undefined as (() => Promise<unknown>) | undefined }));

vi.mock('#lib/server/notes/service.ts', async (original) => {
	const real = await original<typeof import('#lib/server/notes/service.ts')>();
	return {
		...real,
		writeNote: async (...args: Parameters<typeof real.writeNote>) => {
			const result = await real.writeNote(...args);
			await afterWrite.run?.();
			return result;
		}
	};
});
vi.mock('#lib/server/onboarding/milestones.ts', async (original) => ({
	...(await original<typeof import('#lib/server/onboarding/milestones.ts')>()),
	markFirstAgentNote: vi.fn(() => Promise.resolve(false))
}));

let rui: string;
let ana: string;
let shareId: string;
let agent: Scope;

beforeEach(async () => {
	rui = await createUser('Rui');
	agent = { ...siteScope(rui), agent: true, connectionId: await createConnection(rui) };
	({ ownerId: ana, shareId } = await folderSharedWith(rui, 'Obra'));
	vi.mocked(markFirstAgentNote).mockClear();
});
afterEach(() => {
	afterWrite.run = undefined;
});

describe('a share that its owner ends just after write_note stored a note in it', () => {
	for (const at of ['@Obra', 'Projetos/Obra']) {
		it(`answers that the note is there, at ${at}`, async () => {
			if (at !== '@Obra') {
				await ws.createFolder(siteScope(rui), 'Projetos');
				await ws.placeSharedFolder(siteScope(rui), '@Obra', 'Projetos');
			}
			afterWrite.run = () => revokeShare(ana, shareId);
			const r = await callTool(agent, 'write_note', { path: `${at}/Nova.md`, content: 'olá' });
			expect(r).toMatchObject({ isError: false });
			expect(r.text).toContain(`Created ${at}/Nova.md (version 1)`);
			expect((await readNote(siteScope(ana), 'Obra/Nova.md')).content).toBe('olá');
			// The note is not one of the person's own, so it is not their first one by an assistant.
			expect(markFirstAgentNote).not.toHaveBeenCalled();
		});
	}

	it('still counts a note of their own as one', async () => {
		await callTool(agent, 'write_note', { path: 'Nova.md', content: 'olá' });
		expect(markFirstAgentNote).toHaveBeenCalledExactlyOnceWith(rui, 'Nova.md');
	});
});
