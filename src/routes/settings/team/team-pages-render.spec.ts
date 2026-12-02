import { eq } from 'drizzle-orm';
import { stringify } from 'devalue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../tests/helpers/users';
import { renderNote } from '#lib/markdown/render.ts';
import { contextOptions } from '#lib/markdown/render-data.ts';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import * as engine from '#lib/server/emails/engine.ts';
import type { NoteRender } from '#lib/server/notes/note-html.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { workerPool } from '#lib/server/render/note-render.ts';
import { acceptInvitation, createTeam, inviteMember, teamFor } from '#lib/server/teams/teams.ts';
import { load as teamLoad } from './+page.server';
import { load as historyLoad } from './history/[...path]/+page.server';

/*
 * The team's pages run no job in the server's worker pool (decision 0151): a team note's
 * version renders in the admin's browser from its markdown, and the settings page sends no
 * text of the team skills, which it links to.
 */

const config: PlansConfig = {
	defaultPlan: 'free',
	plans: {
		free: {
			notes: 50,
			notesPerAcceptedInvite: 0,
			notesMax: null,
			assistants: 3,
			historyDays: null,
			sharedFolders: 3,
			warnAtNotes: [],
			checkout: false
		}
	},
	teams: {
		memberPlan: 'free',
		minSeats: 3,
		maxSeats: 8,
		trial: { days: 21, seats: 4 },
		checkout: true
	}
};

type HistoryPage = {
	title: string;
	shown: { content: string; render: NoteRender | null } & Record<string, unknown>;
};

let admin: string;
let member: string;
let mount: string;

const FIRST = '# Plano da equipa\n\nVer ![[Pessoal]] e [[Pessoal]].';
const SKILL = '---\nname: tom\ndescription: O tom da equipa\n---\nTratar por **tu**.';

/** The event of a page load for `userId`. */
function event(userId: string, params: Record<string, string>, url: string) {
	return {
		params,
		locals: { user: { id: userId, name: 'Admin' } },
		url: new URL(url),
		cookies: { get: () => undefined },
		depends: () => undefined
	} as never;
}

beforeEach(async () => {
	setPlansConfigForTests(config);
	vi.spyOn(engine, 'afterNoteCreated').mockResolvedValue();
	admin = await createUser('Admin');
	member = await createUser('Ana');
	await createTeam({
		creatorId: admin,
		name: `Equipa ${Math.random().toString(36).slice(2, 8)}`,
		trial: true
	});
	const [{ email }] = await db.select({ email: user.email }).from(user).where(eq(user.id, member));
	const { invitation } = await inviteMember(admin, email);
	await acceptInvitation(member, invitation.id);
	mount = `@${(await teamFor(admin))!.mount}`;
	// A personal note of the member, which the admin cannot open.
	await ws.writeNote(siteScope(member), 'Pessoal.md', 'TEXTO PESSOAL DA ANA');
	await ws.writeNote(siteScope(member), `${mount}/Plano.md`, FIRST);
	await ws.writeNote(siteScope(member), `${mount}/Plano.md`, 'Segunda versão.');
	await ws.writeNote(siteScope(admin), `${mount}/Skills/tom.md`, SKILL);
});

afterEach(() => {
	setPlansConfigForTests(undefined);
	vi.restoreAllMocks();
});

describe('the history of a team note', () => {
	it('sends the version and its render input, no HTML, and runs no job in the pool', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		const page = (await historyLoad(
			event(admin, { path: 'Plano.md' }, 'http://localhost/settings/team/history/Plano.md?v=1')
		)) as unknown as HistoryPage;
		expect(run).not.toHaveBeenCalled();
		expect(page.shown).not.toHaveProperty('html');
		expect(page.shown.content).toBe(FIRST);
		// The note's title now: its current text has no title of its own, so its file name.
		expect(page.title).toBe('Plano');
		// No other note is read for it: neither an embed nor a note the admin cannot open.
		expect(page.shown.render?.context.notes.size).toBe(0);
		const sent = stringify(page);
		expect(sent).not.toContain('TEXTO PESSOAL DA ANA');
		expect(sent).not.toMatch(/<(p|a|h1|h2|div|span)[\s>]/);
		const render = page.shown.render!;
		const html = renderNote(FIRST, { ...contextOptions(render.context), ...render.words });
		expect(html).toContain('Plano da equipa');
		expect(html).not.toContain('TEXTO PESSOAL DA ANA');
	});
});

describe('the team settings page', () => {
	it('lists the team skills without their text, and runs no job in the pool', async () => {
		const run = vi.spyOn(workerPool(), 'run');
		const page = (await teamLoad(
			event(admin, {}, 'http://localhost/settings/team')
		)) as unknown as { skills: Record<string, unknown>[] };
		expect(run).not.toHaveBeenCalled();
		expect(page.skills).toEqual([
			{ name: 'tom', description: 'O tom da equipa', path: `${mount}/Skills/tom.md` }
		]);
		expect(stringify(page.skills)).not.toContain('Tratar por');
	});
});
