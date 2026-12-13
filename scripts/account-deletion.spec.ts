import { createHash, randomUUID } from 'node:crypto';
import { desc, eq, inArray, sql as raw } from 'drizzle-orm';
import postgres from 'postgres';
import type Stripe from 'stripe';
import { loadEnv } from 'vite';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { createUser } from '../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import {
	account,
	admin,
	adminAction,
	billingProfile,
	connection,
	connectionFolder,
	connectionUsage,
	deletedAccount,
	emailLog,
	emailPreference,
	favourite,
	folder,
	instance,
	inviteRedemption,
	note,
	notebookPreference,
	noteVersion,
	oauthClient,
	oauthConsent,
	oauthRefreshToken,
	passkey,
	rateLimit,
	session,
	share,
	shareDecline,
	subscription,
	team,
	teamEvent,
	teamInvitation,
	teamMember,
	teamTrial,
	user,
	userMilestone,
	userPlan,
	userSuspension,
	verification
} from '#lib/server/db/schema.ts';
import { enforce } from '#lib/server/rate-limit/limiter.ts';
import { effectiveRules, type RateLimitName } from '#lib/server/rate-limit/rules.ts';
import { TEAM_OWNER_EMAIL_DOMAIN, TEAM_OWNER_ID_PREFIX } from '#lib/server/teams/state.ts';
import { analyticsId } from '#lib/server/posthog.ts';
import {
	AccountDeletionError,
	deleteAccount,
	deletedAccountHash,
	formatPlan,
	planAccountDeletion,
	planRedeletion,
	redeleteFromHashes,
	sharedFoldersLine,
	TEAM_ACCOUNT_PREFIX
} from './account-deletion.ts';
import { cancelAfterDeletion, testModeStripe } from './stripe-cancel.ts';

const client = postgres(loadEnv('test', process.cwd(), '').DATABASE_URL, {
	max: 1,
	onnotice: () => {}
});
afterAll(() => client.end());

const DAY = 24 * 3600 * 1000;

async function emailOf(id: string): Promise<string> {
	const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
	return row.email;
}

async function addNote(ownerId: string, path: string, deleted = false, actorId = ownerId) {
	const [n] = await db
		.insert(note)
		.values({ ownerId, path, content: `# ${path}`, deletedAt: deleted ? new Date() : null })
		.returning();
	await db.insert(noteVersion).values({
		noteId: n.id,
		version: 1,
		kind: 'create',
		path,
		content: n.content,
		actorUserId: actorId
	});
	return n;
}

async function addFolder(ownerId: string, path: string) {
	const [f] = await db.insert(folder).values({ ownerId, path }).returning();
	return f;
}

/** A team with its space's own account, and its members with their roles. */
async function addTeam(members: [string, 'admin' | 'member'][]) {
	const ownerId = `${TEAM_OWNER_ID_PREFIX}${randomUUID()}`;
	await db.insert(user).values({
		id: ownerId,
		name: 'Team',
		email: `${ownerId.replace('_', '-')}@${TEAM_OWNER_EMAIL_DOMAIN}`
	});
	const space = await addFolder(ownerId, 'Team');
	const [t] = await db
		.insert(team)
		.values({
			name: 'Equipa',
			ownerUserId: ownerId,
			folderId: space.id,
			status: 'active',
			seats: 5
		})
		.returning();
	for (const [userId, role] of members) {
		await db.insert(teamMember).values({ teamId: t.id, userId, role, mountName: 'Equipa' });
	}
	return { team: t, ownerId, space };
}

async function rowsOf(id: string): Promise<Record<string, number>> {
	const [row] = await db.execute<Record<string, number>>(raw`
		select
			(select count(*) from note where owner_id = ${id})::int as notes,
			(select count(*) from folder where owner_id = ${id})::int as folders,
			(select count(*) from connection where user_id = ${id})::int as connections,
			(select count(*) from session where user_id = ${id})::int as sessions,
			(select count(*) from passkey where user_id = ${id})::int as passkeys,
			(select count(*) from account where user_id = ${id})::int as accounts,
			(select count(*) from email_log where user_id = ${id})::int as emails,
			(select count(*) from favourite where user_id = ${id})::int as favourites,
			(select count(*) from team_member where user_id = ${id})::int as memberships,
			(select count(*) from oauth_client where user_id = ${id})::int as clients,
			(select count(*) from oauth_consent where user_id = ${id})::int as consents,
			(select count(*) from "user" where id = ${id})::int as users`);
	return row;
}

describe('deleting an account', () => {
	it('shows the counts in a dry run, then deletes everything in one go', async () => {
		const id = await createUser('Ana');
		const email = await emailOf(id);
		const other = await createUser('Rui');
		const otherEmail = await emailOf(other);

		const own = await addFolder(id, 'Projects');
		const live = await addNote(id, 'Projects/Plan.md');
		await addNote(id, 'Old.md', true);
		await db.insert(favourite).values({ userId: id, noteId: live.id });
		await db.insert(userSuspension).values({ userId: id });
		// A pending share made, and one received and accepted from someone else.
		await db.insert(share).values({
			folderId: own.id,
			ownerId: id,
			granteeEmail: otherEmail,
			granteeId: other,
			access: 'read'
		});
		const theirs = await addFolder(other, 'Shared');
		const theirNote = await addNote(other, 'Shared/Notes.md');
		await db.insert(noteVersion).values({
			noteId: theirNote.id,
			version: 2,
			kind: 'update',
			path: theirNote.path,
			content: 'edited by Ana',
			actorUserId: id
		});
		await db.insert(share).values({
			folderId: theirs.id,
			ownerId: other,
			granteeEmail: email,
			granteeId: id,
			access: 'write',
			status: 'accepted',
			mountName: 'Shared'
		});
		const another = await addFolder(other, 'Declined');
		await db.insert(shareDecline).values({ folderId: another.id, granteeEmail: email });

		const [conn] = await db
			.insert(connection)
			.values({ userId: id, name: 'Claude', kind: 'api_token', access: 'write', allFolders: true })
			.returning();
		await db.insert(connectionUsage).values({ connectionId: conn.id, day: '2026-11-20', reads: 3 });

		// A manual client of Ana's that Rui connected through, and Ana's consent on an anonymous one.
		const clientId = `client-${randomUUID()}`;
		await db
			.insert(oauthClient)
			.values({ id: randomUUID(), clientId, userId: id, redirectUris: ['https://a.example/cb'] });
		const [theirConn] = await db
			.insert(connection)
			.values({
				userId: other,
				name: 'Gemini',
				kind: 'oauth',
				access: 'read',
				allFolders: true,
				status: 'active',
				clientId
			})
			.returning();
		await db.insert(oauthRefreshToken).values({
			id: randomUUID(),
			token: randomUUID(),
			clientId,
			userId: other,
			referenceId: theirConn.id,
			expiresAt: new Date(Date.now() + DAY),
			createdAt: new Date(),
			scopes: []
		});
		const anonymous = `anon-${randomUUID()}`;
		await db
			.insert(oauthClient)
			.values({ id: randomUUID(), clientId: anonymous, redirectUris: ['https://b.example/cb'] });
		await db.insert(oauthConsent).values({
			id: randomUUID(),
			clientId: anonymous,
			userId: id,
			scopes: [],
			createdAt: new Date(),
			updatedAt: new Date()
		});

		await db.insert(session).values({
			id: randomUUID(),
			token: randomUUID(),
			userId: id,
			expiresAt: new Date(Date.now() + DAY),
			updatedAt: new Date()
		});
		await db.insert(passkey).values({
			id: randomUUID(),
			publicKey: 'key',
			userId: id,
			credentialID: randomUUID(),
			counter: 0,
			deviceType: 'singleDevice',
			backedUp: false
		});
		await db.insert(account).values({
			id: randomUUID(),
			accountId: id,
			providerId: 'magic-link',
			userId: id,
			updatedAt: new Date()
		});
		await db.insert(emailLog).values({ userId: id, emailId: 'A1', key: 'A1' });
		await db.insert(emailPreference).values({ userId: id, unsubscribeToken: randomUUID() });
		await db.insert(userMilestone).values({ userId: id, firstSignInAt: new Date() });
		await db.insert(notebookPreference).values({ userId: id, noteOrder: 'changed' });
		await db.insert(userPlan).values({ userId: id, plan: 'personal' });
		await db.insert(subscription).values({
			userId: id,
			plan: 'personal',
			interval: 'month',
			status: 'active',
			periodEnd: new Date(Date.now() + 30 * DAY)
		});
		await db.insert(billingProfile).values({ userId: id, name: 'Ana', country: 'PT' });
		await db.insert(inviteRedemption).values({ newUserId: other, inviterId: id });

		// A team Ana is a member of, with its trial record and an invitation to her address.
		const { team: t } = await addTeam([
			[other, 'admin'],
			[id, 'member']
		]);
		await db.insert(teamTrial).values({ userId: id });
		const second = await addTeam([[await createUser(), 'admin']]);
		await db.insert(teamInvitation).values({ teamId: second.team.id, email, invitedBy: other });
		await db.insert(teamEvent).values([
			{ teamId: t.id, kind: 'member_joined', actorId: id, actorLabel: `Ana <${email}>` },
			{ teamId: t.id, kind: 'member_invited', actorId: other, subject: email }
		]);

		// A pending sign-in link and request counters, with near misses that stay.
		await db.insert(verification).values([
			{
				id: randomUUID(),
				identifier: randomUUID(),
				value: `{"email":"${email}","name":""}`,
				expiresAt: new Date(Date.now() + DAY)
			},
			{
				id: randomUUID(),
				identifier: randomUUID(),
				value: `{"email":"x${email}"}`,
				expiresAt: new Date(Date.now() + DAY)
			},
			// A sign-in code holds the email in its identifier, never in its value.
			{
				id: randomUUID(),
				identifier: `sign-in-otp-${email.toLowerCase()}`,
				value: 'hash:0',
				expiresAt: new Date(Date.now() + DAY)
			},
			{
				id: randomUUID(),
				identifier: `sign-in-otp-x${email.toLowerCase()}`,
				value: 'hash:0',
				expiresAt: new Date(Date.now() + DAY)
			}
		]);
		const later = new Date(Date.now() + 3600_000);
		const strayKey = `signin_email:x${email}`;
		await db.insert(rateLimit).values([
			{ key: `signin_email:${email}`, count: 1, resetAt: later },
			{ key: `export_user:${id}`, count: 1, resetAt: later },
			{ key: `mcp_connection:${conn.id}`, count: 1, resetAt: later },
			{ key: strayKey, count: 1, resetAt: later }
		]);

		const plan = await planAccountDeletion(client, email.toUpperCase());
		expect(plan.account.id).toBe(id);
		expect(plan.refusals).toEqual([]);
		expect(plan.deletes).toEqual({
			notes: 1,
			notesInBin: 1,
			versions: 2,
			folders: 1,
			sharesMade: 1,
			sharedFolders: 0,
			sharedPeople: 0,
			othersFolderChoices: 0,
			sharesReceived: 1,
			declines: 1,
			favourites: 1,
			notebookPreference: 1,
			connections: 1,
			usageDays: 1,
			oauthClients: 1,
			othersConnections: 1,
			oauthTokens: 0,
			oauthConsents: 1,
			sessions: 1,
			passkeys: 1,
			signInMethods: 1,
			emailLog: 1,
			emailPreference: 1,
			milestones: 1,
			plan: 1,
			subscription: 1,
			billingProfile: 1,
			inviteRedemptions: 1,
			teamMembership: 1,
			teamInvitations: 1,
			teamTrial: 1,
			soloTeam: 0,
			soloTeamNotes: 0,
			soloTeamInvitations: 0,
			soloTeamSubscription: 0,
			suspension: 1,
			signInLinks: 2,
			requestCounters: 3,
			allowList: 0,
			setupAdminEmail: 0
		});
		expect(plan.keeps).toEqual({
			teamEvents: 2,
			teamsLeft: 1,
			versionsInOthersNotes: 1,
			adminActions: 0,
			deletionHash: 1
		});
		const text = formatPlan(plan);
		expect(text).toContain(`<${email}>`);
		expect(text).toMatch(/1 {2}notes in the recycle bin/);
		expect(text).not.toContain('Refused');
		// The dry run changed nothing.
		expect((await rowsOf(id)).users).toBe(1);

		await deleteAccount(client, email);

		expect(await rowsOf(id)).toEqual({
			notes: 0,
			folders: 0,
			connections: 0,
			sessions: 0,
			passkeys: 0,
			accounts: 0,
			emails: 0,
			favourites: 0,
			memberships: 0,
			clients: 0,
			consents: 0,
			users: 0
		});
		expect(
			await db.select().from(notebookPreference).where(eq(notebookPreference.userId, id))
		).toEqual([]);
		expect(await db.select().from(share).where(eq(share.granteeEmail, email))).toEqual([]);
		expect(
			await db.select().from(shareDecline).where(eq(shareDecline.granteeEmail, email))
		).toEqual([]);
		expect(await db.select().from(teamInvitation).where(eq(teamInvitation.email, email))).toEqual(
			[]
		);
		const links = await db
			.select({ identifier: verification.identifier, value: verification.value })
			.from(verification);
		expect(links.map((l) => l.value)).not.toContain(`{"email":"${email}","name":""}`);
		expect(links.map((l) => l.value)).toContain(`{"email":"x${email}"}`);
		expect(links.map((l) => l.identifier)).not.toContain(`sign-in-otp-${email.toLowerCase()}`);
		expect(links.map((l) => l.identifier)).toContain(`sign-in-otp-x${email.toLowerCase()}`);
		const counters = await db.select({ key: rateLimit.key }).from(rateLimit);
		expect(counters.map((c) => c.key).filter((k) => k.includes(email) || k.includes(id))).toEqual([
			strayKey
		]);

		// Rui keeps his notes, his folder and the version Ana wrote, without her; his connection
		// through her client is revoked and its tokens are gone with the client.
		expect((await rowsOf(other)).notes).toBe(1);
		const versions = await db
			.select({ actor: noteVersion.actorUserId })
			.from(noteVersion)
			.where(eq(noteVersion.noteId, theirNote.id));
		expect(versions).toHaveLength(2);
		expect(versions.every((v) => v.actor !== id)).toBe(true);
		const [revoked] = await db.select().from(connection).where(eq(connection.id, theirConn.id));
		expect(revoked.status).toBe('revoked');
		expect(
			await db.select().from(oauthRefreshToken).where(eq(oauthRefreshToken.clientId, clientId))
		).toEqual([]);
		expect(
			await db.select().from(oauthClient).where(eq(oauthClient.clientId, anonymous))
		).toHaveLength(1);
		// The team stays, with its audit rows and their copied labels, and a row that Ana left.
		const events = await db.select().from(teamEvent).where(eq(teamEvent.teamId, t.id));
		expect(events).toHaveLength(3);
		expect(events.find((e) => e.kind === 'member_joined')).toMatchObject({
			actorId: null,
			actorLabel: `Ana <${email}>`
		});
		expect(events.find((e) => e.kind === 'member_left')).toMatchObject({
			actorId: null,
			actorLabel: `Ana <${email}>`,
			subject: email,
			via: null,
			details: { reason: 'account deleted' }
		});
		expect(await db.select().from(teamMember).where(eq(teamMember.teamId, t.id))).toHaveLength(1);
		// The second team, which only invited her, logs nothing.
		expect(await db.select().from(teamEvent).where(eq(teamEvent.teamId, second.team.id))).toEqual(
			[]
		);
	});

	it('lets an admin go when the team keeps another admin, and logs that they left', async () => {
		const id = await createUser('Ana');
		const email = await emailOf(id);
		const other = await createUser();
		const { team: t } = await addTeam([
			[id, 'admin'],
			[other, 'admin']
		]);
		await db.insert(teamEvent).values({
			teamId: t.id,
			kind: 'note_created',
			actorId: id,
			actorLabel: `Ana <${email}>`,
			subject: 'Plan.md'
		});
		const plan = await planAccountDeletion(client, email);
		expect(plan.refusals).toEqual([]);
		expect(plan.keeps).toMatchObject({ teamEvents: 1, teamsLeft: 1 });
		expect(plan.deletes.soloTeam).toBe(0);

		await deleteAccount(client, email);
		const left = await db.select().from(teamMember).where(eq(teamMember.teamId, t.id));
		expect(left.map((m) => m.userId)).toEqual([other]);
		const events = await db.select().from(teamEvent).where(eq(teamEvent.teamId, t.id));
		// Her name and email stay in every row, with nothing pointing at the account.
		expect(events.map((e) => [e.kind, e.actorId, e.actorLabel]).sort()).toEqual(
			[
				['member_left', null, `Ana <${email}>`],
				['note_created', null, `Ana <${email}>`]
			].sort()
		);
		expect(events.find((e) => e.kind === 'member_left')).toMatchObject({
			subject: email,
			details: { reason: 'account deleted' }
		});
	});

	it('copies the bare email when the person has no name', async () => {
		const id = await createUser(' ');
		const email = await emailOf(id);
		const { team: t } = await addTeam([
			[await createUser(), 'admin'],
			[id, 'member']
		]);
		await deleteAccount(client, email);
		const [row] = await db.select().from(teamEvent).where(eq(teamEvent.teamId, t.id));
		expect(row).toMatchObject({ kind: 'member_left', actorLabel: email, subject: email });
	});

	it('refuses the only admin of a team with other members and changes nothing', async () => {
		const id = await createUser();
		const other = await createUser();
		const { team: t, ownerId } = await addTeam([
			[id, 'admin'],
			[other, 'member']
		]);
		await addNote(ownerId, 'Team/Plan.md', false, id);
		const email = await emailOf(id);
		const plan = await planAccountDeletion(client, email);
		expect(plan.refusals.map((r) => r.code)).toEqual(['last_admin']);
		expect(plan.refusals[0].message).toContain('which has 1 other member.');
		expect(plan.deletes.soloTeam).toBe(0);

		const err = await deleteAccount(client, email).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(AccountDeletionError);
		expect((err as AccountDeletionError).code).toBe('refused');
		expect((err as AccountDeletionError).plan?.refusals.map((r) => r.code)).toEqual(['last_admin']);
		expect(await rowsOf(id)).toMatchObject({ users: 1, memberships: 1 });
		expect(await db.select().from(team).where(eq(team.id, t.id))).toHaveLength(1);
		expect(await db.select().from(teamMember).where(eq(teamMember.teamId, t.id))).toHaveLength(2);
		expect(await db.select().from(teamEvent).where(eq(teamEvent.teamId, t.id))).toEqual([]);
		expect((await rowsOf(ownerId)).notes).toBe(1);
	});

	it('deletes a team where the account is the only member, with its space, invitations and subscription', async () => {
		const id = await createUser();
		const email = await emailOf(id);
		const { team: t, ownerId, space } = await addTeam([[id, 'admin']]);
		await addNote(ownerId, 'Team/Plan.md', false, id);
		await addNote(ownerId, 'Team/Old.md', true, id);
		await addFolder(ownerId, 'Team/Archive');
		const invited = `guest-${randomUUID()}@example.test`;
		await db.insert(teamInvitation).values({ teamId: t.id, email: invited, invitedBy: id });
		await db.insert(teamEvent).values({ teamId: t.id, kind: 'team_created', actorId: id });
		await db.insert(teamTrial).values({ userId: id, teamId: t.id });
		await db.insert(subscription).values({
			userId: ownerId,
			plan: 'team',
			interval: 'year',
			status: 'active',
			periodEnd: new Date(Date.now() + 300 * DAY)
		});
		await db.insert(billingProfile).values({ userId: ownerId, name: 'Equipa Lda', country: 'PT' });
		await db.insert(emailLog).values({ userId: ownerId, emailId: 'D1T', key: 'D1T' });
		// Someone else's team and notes stay.
		const bystander = await createUser();
		const theirs = await addTeam([[bystander, 'admin']]);
		await addNote(theirs.ownerId, 'Team/Theirs.md', false, bystander);

		const plan = await planAccountDeletion(client, email);
		expect(plan.refusals).toEqual([]);
		expect(plan.deletes).toMatchObject({
			teamMembership: 1,
			soloTeam: 1,
			soloTeamNotes: 2,
			soloTeamInvitations: 1,
			soloTeamSubscription: 1
		});
		// The team's own log and the versions in its notes go with it, so nothing of them stays.
		expect(plan.keeps).toMatchObject({ teamEvents: 0, teamsLeft: 0, versionsInOthersNotes: 0 });
		expect(formatPlan(plan)).toMatch(/1 {2}team where the account is the only member/);

		await deleteAccount(client, email);
		expect((await rowsOf(id)).users).toBe(0);
		expect(await rowsOf(ownerId)).toMatchObject({ users: 0, notes: 0, folders: 0, emails: 0 });
		expect(await db.select().from(team).where(eq(team.id, t.id))).toEqual([]);
		expect(await db.select().from(folder).where(eq(folder.id, space.id))).toEqual([]);
		expect(await db.select().from(teamInvitation).where(eq(teamInvitation.teamId, t.id))).toEqual(
			[]
		);
		expect(await db.select().from(teamEvent).where(eq(teamEvent.teamId, t.id))).toEqual([]);
		expect(await db.select().from(subscription).where(eq(subscription.userId, ownerId))).toEqual(
			[]
		);
		expect(
			await db.select().from(billingProfile).where(eq(billingProfile.userId, ownerId))
		).toEqual([]);
		expect(await db.select().from(team).where(eq(team.id, theirs.team.id))).toHaveLength(1);
		expect((await rowsOf(theirs.ownerId)).notes).toBe(1);
	});

	it('deletes the folders others accepted for them too, with what they wrote there and their folder choices', async () => {
		const id = await createUser();
		const email = await emailOf(id);
		const [rui, bea, eva] = [await createUser(), await createUser(), await createUser()];
		const shared = await addFolder(id, 'Shared');
		const other = await addFolder(id, 'Family');
		const written = await addNote(id, 'Shared/By Rui.md', false, rui);
		await addNote(id, 'Family/List.md', false, bea);
		const base = { ownerId: id, access: 'write' as const, status: 'accepted' as const };
		await db.insert(share).values([
			{
				...base,
				folderId: shared.id,
				granteeEmail: await emailOf(rui),
				granteeId: rui,
				mountName: 'S'
			},
			{
				...base,
				folderId: shared.id,
				granteeEmail: await emailOf(bea),
				granteeId: bea,
				mountName: 'S'
			},
			{
				...base,
				folderId: other.id,
				granteeEmail: await emailOf(bea),
				granteeId: bea,
				mountName: 'F'
			},
			{
				folderId: other.id,
				ownerId: id,
				access: 'read',
				granteeEmail: await emailOf(eva),
				granteeId: eva,
				status: 'pending'
			}
		]);
		// Rui's token sees only the shared folder and one of his own; he starred a note in it.
		const ruisOwn = await addFolder(rui, 'Mine');
		const ruisNote = await addNote(rui, 'Mine/Diary.md');
		const [token] = await db
			.insert(connection)
			.values({
				userId: rui,
				name: 'Claude',
				kind: 'api_token',
				access: 'write',
				allFolders: false
			})
			.returning();
		await db.insert(connectionFolder).values([
			{ connectionId: token.id, folderId: shared.id },
			{ connectionId: token.id, folderId: ruisOwn.id }
		]);
		await db.insert(favourite).values([
			{ userId: rui, noteId: written.id },
			{ userId: rui, noteId: ruisNote.id }
		]);

		const plan = await planAccountDeletion(client, email);
		expect(plan.refusals).toEqual([]);
		expect(plan.deletes).toMatchObject({
			sharedFolders: 2,
			sharedPeople: 2,
			sharesMade: 1,
			othersFolderChoices: 1,
			notes: 2
		});
		expect(formatPlan(plan)).toMatch(/2 {2}folders other people accepted/);
		expect(formatPlan(plan)).toMatch(/2 {2}people who accepted those folders/);
		expect(sharedFoldersLine({ folders: 2, people: 2 })).toBe(
			'Deleting it also deletes 2 folders that 2 other people accepted, with what they wrote there.'
		);
		expect(sharedFoldersLine({ folders: 1, people: 1 })).toBe(
			'Deleting it also deletes 1 folder that 1 other person accepted, with what they wrote there.'
		);
		expect(sharedFoldersLine({ folders: 0, people: 0 })).toBeNull();

		await deleteAccount(client, email);
		expect(await db.select().from(share).where(eq(share.ownerId, id))).toEqual([]);
		expect(await db.select().from(note).where(eq(note.id, written.id))).toEqual([]);
		expect(
			await db.select().from(connectionFolder).where(eq(connectionFolder.connectionId, token.id))
		).toEqual([{ connectionId: token.id, folderId: ruisOwn.id }]);
		// Their own notebooks, tokens and favourites of their own notes are untouched.
		expect(await db.select().from(connection).where(eq(connection.id, token.id))).toHaveLength(1);
		expect(
			(await db.select().from(favourite).where(eq(favourite.userId, rui))).map((f) => f.noteId)
		).toEqual([ruisNote.id]);
		for (const p of [rui, bea, eva]) expect((await rowsOf(p)).users).toBe(1);
		expect(await rowsOf(rui)).toMatchObject({ notes: 1, folders: 1, connections: 1 });
	});

	it('deletes nothing when a later step fails, with a team of one and folders others accepted', async () => {
		const id = await createUser();
		const email = await emailOf(id);
		const guest = await createUser();
		const f = await addFolder(id, 'Shared');
		const [s] = await db
			.insert(share)
			.values({
				folderId: f.id,
				ownerId: id,
				granteeEmail: await emailOf(guest),
				granteeId: guest,
				access: 'read',
				status: 'accepted',
				mountName: 'Shared'
			})
			.returning();
		const solo = await addTeam([[id, 'admin']]);
		await addNote(solo.ownerId, 'Team/Plan.md', false, id);
		const fail = { record: () => Promise.reject(new Error('log refused')) };

		await expect(deleteAccount(client, email, fail)).rejects.toThrow('log refused');
		expect((await rowsOf(id)).users).toBe(1);
		expect(await db.select().from(share).where(eq(share.id, s.id))).toHaveLength(1);
		expect(await db.select().from(folder).where(eq(folder.id, f.id))).toHaveLength(1);
		expect(await db.select().from(team).where(eq(team.id, solo.team.id))).toHaveLength(1);
		expect(await rowsOf(solo.ownerId)).toMatchObject({ users: 1, notes: 1 });
		expect(
			await db
				.select()
				.from(deletedAccount)
				.where(eq(deletedAccount.idHash, deletedAccountHash(id)))
		).toEqual([]);

		// A member who leaves a team: no "left" row, and still a member.
		const member = await createUser();
		const left = await addTeam([
			[await createUser(), 'admin'],
			[member, 'member']
		]);
		await expect(deleteAccount(client, await emailOf(member), fail)).rejects.toThrow('log refused');
		expect(await db.select().from(teamEvent).where(eq(teamEvent.teamId, left.team.id))).toEqual([]);
		expect(
			await db.select().from(teamMember).where(eq(teamMember.teamId, left.team.id))
		).toHaveLength(2);
	});

	it("refuses a team space's own account", async () => {
		const member = await createUser();
		const { ownerId, team: t } = await addTeam([[member, 'admin']]);
		expect(TEAM_ACCOUNT_PREFIX).toBe(TEAM_OWNER_ID_PREFIX);
		const email = await emailOf(ownerId);
		const plan = await planAccountDeletion(client, email);
		expect(plan.refusals.map((r) => r.code)).toEqual(['team_space']);
		await expect(deleteAccount(client, email)).rejects.toThrow(AccountDeletionError);
		expect(await db.select().from(team).where(eq(team.id, t.id))).toHaveLength(1);
	});

	it('refuses an admin of the installation', async () => {
		const id = await createUser();
		await db.insert(admin).values({ userId: id, source: 'admin' });
		try {
			const plan = await planAccountDeletion(client, await emailOf(id));
			expect(plan.refusals.map((r) => r.code)).toEqual(['instance_admin']);
			await expect(deleteAccount(client, await emailOf(id))).rejects.toThrow(AccountDeletionError);
		} finally {
			await db.delete(admin).where(eq(admin.userId, id));
		}
	});

	it('runs the caller’s record step in the same transaction, and keeps the admin log rows without the id', async () => {
		const id = await createUser();
		const [earlier] = await db
			.insert(adminAction)
			.values({ action: 'account_suspended', targetUserId: id, details: { sessions: 2 } })
			.returning({ id: adminAction.id });
		const plan = await deleteAccount(client, await emailOf(id), {
			record: (tx) =>
				tx`insert into admin_action (action, target_user_id) values ('account_deleted', ${id})`
		});
		expect(plan.keeps.adminActions).toBe(1);
		expect(await db.select().from(adminAction).where(eq(adminAction.targetUserId, id))).toEqual([]);
		const [kept] = await db.select().from(adminAction).where(eq(adminAction.id, earlier.id));
		expect(kept).toMatchObject({
			action: 'account_suspended',
			targetUserId: null,
			details: { sessions: 2, deletedAccount: true }
		});
		const [recorded] = await db
			.select()
			.from(adminAction)
			.where(eq(adminAction.action, 'account_deleted'))
			.orderBy(desc(adminAction.at))
			.limit(1);
		expect(recorded).toMatchObject({ targetUserId: null, details: { deletedAccount: true } });

		// A failing record step undoes the delete.
		const other = await createUser();
		await expect(
			deleteAccount(client, await emailOf(other), {
				record: () => Promise.reject(new Error('log refused'))
			})
		).rejects.toThrow('log refused');
		expect(await db.select().from(user).where(eq(user.id, other))).toHaveLength(1);
	});

	it('says when no account has the email', async () => {
		const err = await planAccountDeletion(client, 'nobody-here@example.test').catch(
			(e: unknown) => e
		);
		expect(err).toBeInstanceOf(AccountDeletionError);
		expect((err as AccountDeletionError).code).toBe('not_found');
		await expect(deleteAccount(client, 'nobody-here@example.test')).rejects.toThrow(
			'No account has nobody-here@example.test.'
		);
	});

	it('finds the request counters of a mixed-case id by any whole part of the key and nothing else', async () => {
		// Better Auth's ids are mixed case; the limiter lowercases every subject.
		const id = `Ab${randomUUID().replaceAll('-', '').slice(0, 20)}Zy`;
		const email = `ana-${randomUUID()}@example.test`;
		await db.insert(user).values({ id, name: 'Ana', email, emailVerified: true });
		const [conn] = await db
			.insert(connection)
			.values({ userId: id, name: 'Claude', kind: 'api_token', access: 'write', allFolders: true })
			.returning();
		const other = `Rui${randomUUID().replaceAll('-', '').slice(0, 17)}Qx`;
		const otherEmail = `rui-${randomUUID()}@example.test`;

		const rules = effectiveRules(undefined)!;
		const theirs: [RateLimitName, string][] = [
			['export_user', id],
			['share_owner', id],
			['signin_email', email],
			['password_account', email.toUpperCase()],
			['mcp_connection', conn.id],
			['share_pair', `${other}:${email}`],
			['invite_pair', `${id}:${otherEmail}`]
		];
		const strays: [RateLimitName, string][] = [
			['export_user', `${id}x`],
			['export_user', `x${id}`],
			['signin_email', `x${email}`],
			['signin_email', `${email}.evil`],
			['share_pair', `${other}:${email}.evil`],
			['share_pair', `${id}x:${otherEmail}`],
			['invite_pair', `${other}:${otherEmail}`],
			['signin_ip', '203.0.113.9']
		];
		for (const [name, subject] of [...theirs, ...strays]) await enforce([[name, subject]], rules);
		const key = ([name, subject]: [RateLimitName, string]) => `${name}:${subject.toLowerCase()}`;

		const plan = await planAccountDeletion(client, email);
		expect(plan.deletes.requestCounters).toBe(theirs.length);

		await deleteAccount(client, email);
		const left = (await db.select({ key: rateLimit.key }).from(rateLimit)).map((r) => r.key);
		for (const t of theirs) expect(left).not.toContain(key(t));
		for (const s of strays) expect(left).toContain(key(s));
	});

	it('keeps other accounts untouched', async () => {
		const id = await createUser();
		const bystanders = [await createUser(), await createUser()];
		for (const b of bystanders) await addNote(b, 'Mine.md');
		await deleteAccount(client, await emailOf(id));
		const left = await db
			.select({ id: user.id })
			.from(user)
			.where(inArray(user.id, [id, ...bystanders]));
		expect(left.map((u) => u.id).sort()).toEqual([...bystanders].sort());
	});

	it('lists the running Stripe subscriptions in the dry run, and cancels them only after the deletion', async () => {
		const id = await createUser();
		const email = await emailOf(id);
		const { ownerId } = await addTeam([[id, 'admin']]);
		const own = `sub_own_${randomUUID().slice(0, 8)}`;
		const teams = `sub_team_${randomUUID().slice(0, 8)}`;
		const periodEnd = new Date(Date.now() + 20 * DAY);
		const base = { interval: 'month' as const, periodEnd };
		await db.insert(subscription).values([
			{ ...base, userId: id, plan: 'personal', status: 'active', stripeSubscriptionId: own },
			{ ...base, userId: ownerId, plan: 'team', status: 'past_due', stripeSubscriptionId: teams }
		]);
		// Someone else's team with a subscription stays out of it.
		const bystander = await createUser();
		const theirs = await addTeam([[bystander, 'admin']]);
		await db.insert(subscription).values({
			userId: theirs.ownerId,
			plan: 'team',
			interval: 'month',
			status: 'active',
			periodEnd,
			stripeSubscriptionId: `sub_theirs_${randomUUID().slice(0, 8)}`
		});

		const calls: string[] = [];
		const fake = {
			subscriptions: {
				retrieve: (sub: string) => {
					calls.push(`retrieve ${sub}`);
					if (sub === teams) return Promise.reject(new Error('Stripe is down'));
					return Promise.resolve({ id: sub, status: 'active', latest_invoice: null });
				},
				cancel: (sub: string) => {
					calls.push(`cancel ${sub}`);
					return Promise.resolve({ id: sub });
				}
			}
		} as unknown as Stripe;

		// The dry run says what goes to Stripe and calls nothing.
		const plan = await planAccountDeletion(client, email);
		expect([...plan.stripeSubscriptions].sort()).toEqual([own, teams].sort());
		expect(formatPlan(plan)).toContain('Stripe subscriptions cancelled after the deletion:');
		expect(formatPlan(plan)).toContain(own);
		expect(calls).toEqual([]);

		const deleted = await deleteAccount(client, email);
		expect([...deleted.stripeSubscriptions].sort()).toEqual([own, teams].sort());
		const failed = await cancelAfterDeletion(fake, deleted.stripeSubscriptions);
		expect(calls).toContain(`cancel ${own}`);
		expect(failed).toEqual([teams]);
	});

	it('takes only test-mode Stripe keys for the cancellations', () => {
		expect(testModeStripe(undefined)).toBe('STRIPE_SECRET_KEY is not set.');
		expect(testModeStripe('sk_live_abc')).toMatch(/live keys are refused/);
		expect(typeof testModeStripe('sk_test_abc')).toBe('object');
	});

	describe('the hash of a deleted account, and deleting again after a restore', () => {
		it('keeps a labelled one-way hash of the id, never the analytics id or a bare digest', async () => {
			const id = await createUser();
			await deleteAccount(client, await emailOf(id));
			const hash = deletedAccountHash(id);
			expect(hash).toMatch(/^[0-9a-f]{64}$/);
			const [row] = await db.select().from(deletedAccount).where(eq(deletedAccount.idHash, hash));
			expect(row).toBeDefined();
			expect(JSON.stringify(await db.select().from(deletedAccount))).not.toContain(id);
			const analytics = analyticsId(id);
			expect(hash).not.toBe(analytics);
			expect(hash).not.toBe(Buffer.from(analytics, 'base64url').toString('hex'));
			expect(hash).not.toBe(createHash('sha256').update(id).digest('hex'));
		});

		it('finds the restored accounts by their hash and deletes them again in one transaction', async () => {
			const ana = await createUser('Ana');
			const anaEmail = await emailOf(ana);
			const rui = await createUser('Rui');
			const ruiEmail = await emailOf(rui);
			const stays = await createUser('Bea');
			await deleteAccount(client, anaEmail);
			await deleteAccount(client, ruiEmail);
			// A restore brings both back, Rui now an admin of the installation.
			await db.insert(user).values([
				{ id: ana, name: 'Ana', email: anaEmail, emailVerified: true },
				{ id: rui, name: 'Rui', email: ruiEmail, emailVerified: true }
			]);
			await addNote(ana, 'Restored.md');
			await db.insert(admin).values({ userId: rui, source: 'admin' });
			try {
				const plans = await planRedeletion(client);
				const mine = plans.filter((p) => [ana, rui].includes(p.account.id));
				expect(mine.map((p) => p.account.id).sort()).toEqual([ana, rui].sort());
				expect(plans.map((p) => p.account.id)).not.toContain(stays);
				expect(mine.find((p) => p.account.id === ana)?.deletes.notes).toBe(1);

				// One refusal and nothing changes.
				await expect(redeleteFromHashes(client)).rejects.toThrow(AccountDeletionError);
				expect((await rowsOf(ana)).users).toBe(1);
			} finally {
				await db.delete(admin).where(eq(admin.userId, rui));
			}

			const done = await redeleteFromHashes(client);
			expect(done.map((p) => p.account.id)).toEqual(expect.arrayContaining([ana, rui]));
			expect(await rowsOf(ana)).toMatchObject({ users: 0, notes: 0 });
			expect((await rowsOf(rui)).users).toBe(0);
			expect((await rowsOf(stays)).users).toBe(1);
			expect(await planRedeletion(client)).toEqual([]);
		});
	});

	describe('the installation settings that hold the email', () => {
		afterEach(async () => {
			await db
				.update(instance)
				.set({ signups: null, signupAllow: null, adminEmail: null })
				.where(eq(instance.id, 1));
		});

		it('takes the email out of the saved allow list, with a log row in counts, and clears the setup address', async () => {
			const id = await createUser();
			const email = await emailOf(id);
			const actor = await createUser('Admin');
			await db.insert(instance).values({ id: 1 }).onConflictDoNothing();
			await db
				.update(instance)
				.set({
					signups: 'invite-only',
					signupAllow: `x${email}, ${email.toUpperCase()}; @example.org ${email}`,
					adminEmail: email.toLowerCase()
				})
				.where(eq(instance.id, 1));

			const plan = await planAccountDeletion(client, email);
			expect(plan.deletes.allowList).toBe(1);
			expect(plan.deletes.setupAdminEmail).toBe(1);

			await deleteAccount(client, email, { actor: { actorId: actor } });
			const [row] = await db.select().from(instance).where(eq(instance.id, 1));
			expect(row.signupAllow).toBe(`x${email.toLowerCase()}, @example.org`);
			expect(row.signups).toBe('invite-only');
			expect(row.adminEmail).toBeNull();
			const [logged] = await db
				.select()
				.from(adminAction)
				.where(
					raw`${adminAction.action} = 'signups_changed' and ${adminAction.actorId} = ${actor}`
				);
			expect(logged.details).toEqual({
				mode: 'invite-only',
				modeChanged: false,
				added: 0,
				removed: 1,
				total: 2
			});
			expect(JSON.stringify(logged.details)).not.toContain(email.toLowerCase());
		});

		it('leaves a list the Admin tab never saved, and names the script as the actor', async () => {
			const id = await createUser();
			const email = await emailOf(id);
			await db.insert(instance).values({ id: 1 }).onConflictDoNothing();
			await db
				.update(instance)
				.set({ signups: null, signupAllow: email, adminEmail: 'someone-else@example.test' })
				.where(eq(instance.id, 1));
			const plan = await planAccountDeletion(client, email);
			expect(plan.deletes.allowList).toBe(0);
			expect(plan.deletes.setupAdminEmail).toBe(0);
			const before = await db.select({ id: adminAction.id }).from(adminAction);
			await deleteAccount(client, email);
			const [row] = await db.select().from(instance).where(eq(instance.id, 1));
			expect(row.signupAllow).toBe(email);
			expect(row.adminEmail).toBe('someone-else@example.test');
			expect(await db.select({ id: adminAction.id }).from(adminAction)).toHaveLength(before.length);

			// A saved list: the script's row says the script did it.
			const other = await createUser();
			const otherEmail = await emailOf(other);
			await db
				.update(instance)
				.set({ signups: 'open', signupAllow: otherEmail })
				.where(eq(instance.id, 1));
			await deleteAccount(client, otherEmail);
			const rows = (
				await db
					.select()
					.from(adminAction)
					.where(eq(adminAction.action, 'signups_changed'))
					.orderBy(adminAction.at)
			).filter((r) => r.details.by === 'script');
			expect(rows.at(-1)?.details).toMatchObject({
				by: 'script',
				removed: 1,
				total: 0,
				mode: 'open'
			});
			expect(rows.at(-1)?.actorId).toBeNull();
		});
	});
});
