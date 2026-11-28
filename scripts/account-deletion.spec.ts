import { randomUUID } from 'node:crypto';
import { eq, inArray, sql as raw } from 'drizzle-orm';
import postgres from 'postgres';
import { loadEnv } from 'vite';
import { afterAll, describe, expect, it } from 'vitest';
import { createUser } from '../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import {
	account,
	admin,
	adminAction,
	billingProfile,
	connection,
	connectionUsage,
	emailLog,
	emailPreference,
	favourite,
	folder,
	inviteRedemption,
	note,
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
import {
	AccountDeletionError,
	deleteAccount,
	formatPlan,
	planAccountDeletion,
	TEAM_ACCOUNT_PREFIX
} from './account-deletion.ts';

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
			sharesReceived: 1,
			declines: 1,
			favourites: 1,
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
			suspension: 1,
			signInLinks: 1,
			requestCounters: 3
		});
		expect(plan.keeps).toEqual({ teamEvents: 2, versionsInOthersNotes: 1, adminActions: 0 });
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
		expect(await db.select().from(share).where(eq(share.granteeEmail, email))).toEqual([]);
		expect(
			await db.select().from(shareDecline).where(eq(shareDecline.granteeEmail, email))
		).toEqual([]);
		expect(await db.select().from(teamInvitation).where(eq(teamInvitation.email, email))).toEqual(
			[]
		);
		const links = await db.select({ value: verification.value }).from(verification);
		expect(links.map((l) => l.value)).not.toContain(`{"email":"${email}","name":""}`);
		expect(links.map((l) => l.value)).toContain(`{"email":"x${email}"}`);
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
		// The team stays, with its audit rows and their copied labels.
		const events = await db.select().from(teamEvent).where(eq(teamEvent.teamId, t.id));
		expect(events).toHaveLength(2);
		expect(events.find((e) => e.kind === 'member_joined')).toMatchObject({
			actorId: null,
			actorLabel: `Ana <${email}>`
		});
		expect(await db.select().from(teamMember).where(eq(teamMember.teamId, t.id))).toHaveLength(1);
	});

	it('lets an admin go when the team keeps another admin', async () => {
		const id = await createUser();
		const other = await createUser();
		const { team: t } = await addTeam([
			[id, 'admin'],
			[other, 'admin']
		]);
		await deleteAccount(client, await emailOf(id));
		const left = await db.select().from(teamMember).where(eq(teamMember.teamId, t.id));
		expect(left.map((m) => m.userId)).toEqual([other]);
	});

	it('refuses the last admin of a team and changes nothing', async () => {
		const id = await createUser();
		const other = await createUser();
		await addTeam([
			[id, 'admin'],
			[other, 'member']
		]);
		const email = await emailOf(id);
		const plan = await planAccountDeletion(client, email);
		expect(plan.refusals.map((r) => r.code)).toEqual(['last_admin']);
		expect(plan.refusals[0].message).toContain('2 members');

		const err = await deleteAccount(client, email).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(AccountDeletionError);
		expect((err as AccountDeletionError).code).toBe('refused');
		expect((err as AccountDeletionError).plan?.refusals.map((r) => r.code)).toEqual(['last_admin']);
		expect(await rowsOf(id)).toMatchObject({ users: 1, memberships: 1 });
	});

	it('refuses an account whose folder someone accepted, and allows it once declined', async () => {
		const id = await createUser();
		const other = await createUser();
		const f = await addFolder(id, 'Shared');
		await addNote(id, 'Shared/Note.md', false, other);
		const [s] = await db
			.insert(share)
			.values({
				folderId: f.id,
				ownerId: id,
				granteeEmail: await emailOf(other),
				granteeId: other,
				access: 'write',
				status: 'accepted',
				mountName: 'Shared'
			})
			.returning();
		const email = await emailOf(id);
		const plan = await planAccountDeletion(client, email);
		expect(plan.refusals.map((r) => r.code)).toEqual(['shared_folders']);
		expect(plan.refusals[0].message).toContain('1 folder that 1 other person has accepted');
		await expect(deleteAccount(client, email)).rejects.toThrow(AccountDeletionError);
		expect(await db.select().from(share).where(eq(share.id, s.id))).toHaveLength(1);

		await db.update(share).set({ status: 'declined', mountName: null }).where(eq(share.id, s.id));
		await deleteAccount(client, email);
		expect(await db.select().from(folder).where(eq(folder.id, f.id))).toEqual([]);
	});

	it('counts only the pending and declined shares as shares made, and still refuses the accepted ones', async () => {
		const id = await createUser();
		const [a, b, c] = [await createUser(), await createUser(), await createUser()];
		const f = await addFolder(id, 'Shared');
		await addNote(id, 'Shared/Note.md', false, a);
		const base = { folderId: f.id, ownerId: id, access: 'read' as const };
		await db.insert(share).values([
			{ ...base, granteeEmail: await emailOf(a), granteeId: a, status: 'accepted', mountName: 'S' },
			{ ...base, granteeEmail: await emailOf(b), granteeId: b, status: 'pending' },
			{ ...base, granteeEmail: await emailOf(c), granteeId: c, status: 'declined' }
		]);
		const plan = await planAccountDeletion(client, await emailOf(id));
		expect(plan.deletes.sharesMade).toBe(2);
		expect(plan.refusals.map((r) => r.code)).toEqual(['shared_folders']);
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

	it('runs the caller’s record step in the same transaction, and keeps the admin log rows', async () => {
		const id = await createUser();
		await db.insert(adminAction).values({ action: 'account_suspended', targetUserId: id });
		const plan = await deleteAccount(client, await emailOf(id), {
			record: (tx) =>
				tx`insert into admin_action (action, target_user_id) values ('account_deleted', ${id})`
		});
		expect(plan.keeps.adminActions).toBe(1);
		const rows = await db.select().from(adminAction).where(eq(adminAction.targetUserId, id));
		expect(rows.map((r) => r.action).sort()).toEqual(['account_deleted', 'account_suspended']);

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
});
