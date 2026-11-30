import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { shareAccepted } from '../../../../tests/helpers/sharing';
import { db } from '#lib/server/db/index.ts';
import { team, user } from '#lib/server/db/schema.ts';
import { connectorInstructions } from '#lib/server/mcp/instructions.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { acceptInvitation, createTeam, inviteMember, teamFor } from '#lib/server/teams/teams.ts';
import { TEAM_SPACE_FOLDER } from '#lib/server/teams/state.ts';
import { siteScope, type Scope } from './scope';
import * as service from './service';
import * as ws from './workspace';

let owner: string;
let friend: string;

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

/** Where each target of the note leads for the scope, as a plain object for `toEqual`. */
async function links(scope: Scope, path: string, targets: string[]) {
	return Object.fromEntries(await ws.resolveLinks(scope, path, targets));
}

const PLAN_LINKS = [
	'Projetos/Menu',
	'Menu',
	'Projetos/Diário/hoje',
	'hoje',
	'Pessoal/x',
	'Arquivo/Menu.md',
	'Nada'
];

beforeEach(async () => {
	owner = await createUser('Ana');
	friend = await createUser('Rui');
	const site = siteScope(owner);
	await service.writeNote(
		site,
		'Projetos/Plano.md',
		PLAN_LINKS.map((t) => `[[${t}]]`).join(' ') + ' [[Menu#Pratos|o menu]]'
	);
	await service.writeNote(site, 'Projetos/Menu.md', 'Bacalhau');
	await service.writeNote(site, 'Projetos/Diário/hoje.md', 'secreto');
	await service.writeNote(site, 'Pessoal/x.md', 'x');
	// Sorts before Projetos/Menu.md, so a bare [[Menu]] picks it where it can be opened.
	await service.writeNote(site, 'Arquivo/Menu.md', 'antigo');
	await service.setFolderFlags(owner, 'Projetos/Diário', { isPrivate: true });
	// The recipient has notes with the same names in their own notebook.
	await service.writeNote(siteScope(friend), 'Menu.md', 'o meu menu');
	await service.writeNote(siteScope(friend), 'hoje.md', 'o meu dia');
	await service.writeNote(siteScope(friend), 'Notas/a.md', 'a');
});

describe('links in the owner notebook', () => {
	it('resolves every note for the person on the site, private folders included', async () => {
		expect(await links(siteScope(owner), 'Projetos/Plano.md', PLAN_LINKS)).toEqual({
			'Projetos/Menu': 'Projetos/Menu.md',
			Menu: 'Arquivo/Menu.md',
			'Projetos/Diário/hoje': 'Projetos/Diário/hoje.md',
			hoje: 'Projetos/Diário/hoje.md',
			'Pessoal/x': 'Pessoal/x.md',
			'Arquivo/Menu.md': 'Arquivo/Menu.md',
			Nada: null
		});
	});

	it('treats a note in a private folder as missing for an agent', async () => {
		const meta = await ws.getNoteMetadata(agentOf(owner), 'Projetos/Plano.md');
		expect(meta.links).toEqual({
			resolved: ['Projetos/Menu.md', 'Arquivo/Menu.md', 'Pessoal/x.md'],
			unresolved: ['Projetos/Diário/hoje', 'hoje', 'Nada']
		});
	});

	it('treats notes outside the folders of a limited connection as missing', async () => {
		const limited = agentOf(owner, { folderPaths: ['Projetos'], sharedFolderIds: [] });
		expect(await links(limited, 'Projetos/Plano.md', PLAN_LINKS)).toEqual({
			'Projetos/Menu': 'Projetos/Menu.md',
			// Arquivo/Menu.md is out of reach, so the bare name finds the one it can open.
			Menu: 'Projetos/Menu.md',
			'Projetos/Diário/hoje': null,
			hoje: null,
			'Pessoal/x': null,
			'Arquivo/Menu.md': null,
			Nada: null
		});
		const meta = await ws.getNoteMetadata(limited, 'Projetos/Plano.md');
		expect(meta.links).toEqual({
			resolved: ['Projetos/Menu.md'],
			unresolved: ['Projetos/Diário/hoje', 'hoje', 'Pessoal/x', 'Arquivo/Menu.md', 'Nada']
		});
	});
});

describe('links in a shared folder', () => {
	beforeEach(async () => {
		const [folderId] = await service.folderIdsByPath(owner, ['Projetos']);
		await shareAccepted({
			ownerId: owner,
			folderId,
			email: await emailOf(friend),
			access: 'write'
		});
	});

	it("resolves against the owner's notebook, limited to the share, as @mount paths", async () => {
		const expected = {
			'Projetos/Menu': '@Projetos/Menu.md',
			// Never the recipient's own Menu.md, never the owner's Arquivo/Menu.md.
			Menu: '@Projetos/Menu.md',
			'Projetos/Diário/hoje': null,
			// Not the recipient's own hoje.md either: the private one counts as missing.
			hoje: null,
			'Pessoal/x': null,
			'Arquivo/Menu.md': null,
			Nada: null
		};
		expect(await links(siteScope(friend), '@Projetos/Plano.md', PLAN_LINKS)).toEqual(expected);
		expect(await links(agentOf(friend), '@Projetos/Plano.md', PLAN_LINKS)).toEqual(expected);

		for (const scope of [siteScope(friend), agentOf(friend)]) {
			const meta = await ws.getNoteMetadata(scope, '@Projetos/Plano.md');
			expect(meta.links).toEqual({
				resolved: ['@Projetos/Menu.md'],
				unresolved: ['Projetos/Diário/hoje', 'hoje', 'Pessoal/x', 'Arquivo/Menu.md', 'Nada']
			});
		}
	});

	it("resolves @mount links in the reader's own notes, within what they can open", async () => {
		const targets = ['@Projetos/Menu', '@Projetos/Diário/hoje', '@Projetos', '@Outro/x', 'Menu'];
		expect(await links(siteScope(friend), 'Notas/a.md', targets)).toEqual({
			'@Projetos/Menu': '@Projetos/Menu.md',
			'@Projetos/Diário/hoje': null,
			'@Projetos': null,
			'@Outro/x': null,
			Menu: 'Menu.md'
		});
		// A connection limited to an own folder sees neither the share nor the top level.
		const limited = agentOf(friend, { folderPaths: ['Notas'], sharedFolderIds: [] });
		expect(await links(limited, 'Notas/a.md', targets)).toEqual({
			'@Projetos/Menu': null,
			'@Projetos/Diário/hoje': null,
			'@Projetos': null,
			'@Outro/x': null,
			Menu: null
		});
	});
});

describe('links in a team space', () => {
	const config: PlansConfig = {
		defaultPlan: 'free',
		plans: {
			free: {
				notes: 20,
				notesPerAcceptedInvite: 0,
				notesMax: null,
				assistants: 3,
				historyDays: 10,
				sharedFolders: 3,
				warnAtNotes: [],
				checkout: false
			},
			personal: {
				notes: null,
				notesPerAcceptedInvite: 0,
				notesMax: null,
				assistants: null,
				historyDays: null,
				sharedFolders: null,
				warnAtNotes: [],
				checkout: true
			}
		},
		teams: {
			memberPlan: 'personal',
			minSeats: 3,
			maxSeats: 8,
			trial: { days: 21, seats: 4 },
			checkout: true
		}
	};
	beforeEach(() => setPlansConfigForTests(config));
	afterEach(() => setPlansConfigForTests(undefined));

	it("resolves against the team's notebook, limited to the space, as @mount paths", async () => {
		const admin = await createUser('Admin');
		await createTeam({ creatorId: admin, name: 'Cozinha', trial: true });
		const { invitation } = await inviteMember(admin, await emailOf(friend));
		await acceptInvitation(friend, invitation.id);
		const view = (await teamFor(admin))!;
		const [{ ownerUserId }] = await db
			.select({ ownerUserId: team.ownerUserId })
			.from(team)
			.where(eq(team.id, view.id));
		const mount = `@${(await teamFor(friend))!.mount}`;

		const targets = [`${TEAM_SPACE_FOLDER}/Guia`, 'Guia', 'Menu', 'Outro/y', 'Nada'];
		await ws.writeNote(
			siteScope(admin),
			`@${view.mount}/Plano.md`,
			targets.map((t) => `[[${t}]]`).join(' ')
		);
		await ws.writeNote(siteScope(admin), `@${view.mount}/Sub/Guia.md`, 'guia');
		// A note of the team's notebook outside the space, and the member's own Menu.md.
		await service.writeNote(siteScope(ownerUserId), 'Outro/y.md', 'y');

		const expected = {
			[`${TEAM_SPACE_FOLDER}/Guia`]: null,
			Guia: `${mount}/Sub/Guia.md`,
			Menu: null,
			'Outro/y': null,
			Nada: null
		};
		expect(await links(siteScope(friend), `${mount}/Plano.md`, targets)).toEqual(expected);
		const meta = await ws.getNoteMetadata(agentOf(friend), `${mount}/Plano.md`);
		expect(meta.links).toEqual({
			resolved: [`${mount}/Sub/Guia.md`],
			unresolved: [`${TEAM_SPACE_FOLDER}/Guia`, 'Menu', 'Outro/y', 'Nada']
		});

		await ws.writeNote(siteScope(admin), `@${view.mount}/Guia.md`, 'guia de topo');
		expect(await links(siteScope(friend), `${mount}/Plano.md`, targets)).toMatchObject({
			[`${TEAM_SPACE_FOLDER}/Guia`]: `${mount}/Guia.md`,
			Guia: `${mount}/Guia.md`
		});
	});
});

describe('a large notebook', () => {
	it('resolves links to any of more than 500 notes', async () => {
		const many = Array.from({ length: 620 }, (_, i) => ({
			path: `Big/n${String(i).padStart(3, '0')}.md`,
			content: `${i}`
		}));
		await service.createTemplateNotes(owner, many);
		await service.writeNote(siteScope(owner), 'Zz/Index.md', '[[n619]] [[Big/n555]] [[n999]]');
		expect(await links(siteScope(owner), 'Zz/Index.md', ['n619', 'Big/n555', 'n999'])).toEqual({
			n619: 'Big/n619.md',
			'Big/n555': 'Big/n555.md',
			n999: null
		});
		const meta = await ws.getNoteMetadata(agentOf(owner), 'Zz/Index.md');
		expect(meta.links).toEqual({ resolved: ['Big/n619.md', 'Big/n555.md'], unresolved: ['n999'] });
	});
});

describe('the connector instructions', () => {
	it('say how get_note_metadata splits the links', () => {
		expect(connectorInstructions(agentOf(owner))).toMatch(
			/get_note_metadata gives the links of a note in two lists: resolved .* and unresolved/
		);
	});
});
