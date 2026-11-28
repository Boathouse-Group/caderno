import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { siteScope } from '#lib/server/notes/scope.ts';
import * as ws from '#lib/server/notes/workspace.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import { acceptInvitation, createTeam, inviteMember, teamFor } from '#lib/server/teams/teams.ts';
import { GET } from './+server';

const plan = {
	notes: null,
	notesPerAcceptedInvite: 0,
	notesMax: null,
	assistants: null,
	historyDays: null,
	sharedFolders: null,
	warnAtNotes: [],
	checkout: false
};

beforeEach(() =>
	setPlansConfigForTests({
		defaultPlan: 'free',
		plans: { free: plan },
		teams: {
			memberPlan: 'free',
			minSeats: 3,
			maxSeats: 8,
			trial: { days: 21, seats: 4 },
			checkout: true
		}
	})
);
afterEach(() => setPlansConfigForTests(undefined));

function download(userId: string, path: string) {
	return GET({ params: { path }, locals: { user: { id: userId } } } as unknown as Parameters<
		typeof GET
	>[0]);
}

describe('downloading a note', () => {
	it('works for members on the notes they read in the team space, and for nobody else', async () => {
		const admin = await createUser('Admin');
		await createTeam({ creatorId: admin, name: `Equipa ${Date.now()}`, trial: true });
		const member = await createUser('Member');
		const [{ email }] = await db
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, member));
		const { invitation } = await inviteMember(admin, email);
		await acceptInvitation(member, invitation.id);
		const mount = `@${(await teamFor(member))!.mount}`;
		await ws.writeNote(siteScope(admin), `${mount}/Notas/Plano de abril.md`, '# Plano\n\nAbrir.');

		const response = await download(member, `${mount}/Notas/Plano de abril.md`);
		expect(response.status).toBe(200);
		expect(await response.text()).toBe('# Plano\n\nAbrir.');
		expect(response.headers.get('content-type')).toContain('text/markdown');
		expect(decodeURIComponent(response.headers.get('content-disposition') ?? '')).toContain(
			'Plano de abril.md'
		);

		const outsider = await createUser('Outsider');
		await expect(download(outsider, `${mount}/Notas/Plano de abril.md`)).rejects.toMatchObject({
			status: 404
		});
	});
});
