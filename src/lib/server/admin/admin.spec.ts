import { randomUUID } from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sentMails } from '../../../../tests/setup/mail';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import {
	admin,
	adminAction,
	connection,
	folder,
	note,
	session,
	share,
	user,
	userPlan,
	userSuspension
} from '#lib/server/db/schema.ts';
import { createApiToken } from '#lib/server/connections.ts';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import {
	assertCanCreateNote,
	getPlan,
	setNoLimitsForTests,
	setPlanByAdmin
} from '#lib/server/plans/plans.ts';
import {
	AdminError,
	addAdmin,
	ensureConfiguredAdmin,
	isAdmin,
	listAdmins,
	removeAdmin,
	setConfiguredAdminEmailForTests
} from './admins';
import {
	AccountActionRefused,
	accountCard,
	deleteAccountByAdmin,
	endSessions,
	reactivateAccount,
	revokeConnections,
	searchAccounts,
	suspendAccount
} from './accounts';
import { adminLog } from './log';
import { isSuspended, suspendedAnswer } from './suspension';
import { adminChangeEmail } from './emails';

const config: PlansConfig = {
	defaultPlan: 'free',
	plans: {
		free: {
			notes: 1,
			notesPerAcceptedInvite: 0,
			notesMax: null,
			assistants: 1,
			historyDays: 10,
			sharedFolders: 1,
			storageBytes: 10,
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
	}
};

async function emailOf(id: string): Promise<string> {
	return (await db.select({ e: user.email }).from(user).where(eq(user.id, id)))[0].e;
}

/** The admin table holds only the admins a test made, so counts are the test's own. */
async function onlyAdmins(...ids: string[]): Promise<void> {
	await db.delete(admin);
	if (ids.length) await db.insert(admin).values(ids.map((userId) => ({ userId, source: 'admin' })));
}

async function lastAction(targetUserId: string) {
	const [row] = await db
		.select()
		.from(adminAction)
		.where(eq(adminAction.targetUserId, targetUserId))
		.orderBy(desc(adminAction.at))
		.limit(1);
	return row;
}

beforeEach(() => {
	setPlansConfigForTests(config);
	sentMails.length = 0;
});
afterEach(() => {
	setPlansConfigForTests(undefined);
	setConfiguredAdminEmailForTests(undefined);
	setNoLimitsForTests(undefined);
});
afterAll(() => db.delete(admin));

describe('admins', () => {
	it('adds an existing account, logs it and tells every admin, and refuses what is not an account', async () => {
		const first = await createUser('First');
		const second = await createUser('Second');
		await onlyAdmins(first);

		await addAdmin(first, (await emailOf(second)).toUpperCase());
		expect(await isAdmin(second)).toBe(true);
		const row = await lastAction(second);
		expect(row).toMatchObject({
			action: 'admin_added',
			actorId: first,
			details: { source: 'admin' }
		});
		// Both admins hear about it.
		expect(sentMails.map((m) => m.to).sort()).toEqual(
			[await emailOf(first), await emailOf(second)].sort()
		);
		expect(sentMails[0].subject).toContain(await emailOf(second));

		await expect(addAdmin(first, await emailOf(second))).rejects.toMatchObject({
			code: 'already_admin'
		});
		await expect(addAdmin(first, 'nobody@example.test')).rejects.toMatchObject({
			code: 'no_account'
		});
	});

	it('never removes the last admin, even when two removals race', async () => {
		const a = await createUser('A');
		const b = await createUser('B');
		await onlyAdmins(a, b);

		const results = await Promise.allSettled([removeAdmin(a, b), removeAdmin(b, a)]);
		expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
		const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
		expect(failed.reason).toBeInstanceOf(AdminError);
		expect((failed.reason as AdminError).code).toBe('last_admin');
		expect(await listAdmins()).toHaveLength(1);
	});

	it('keeps the admin the configuration names, and tells the removed admin too', async () => {
		const configured = await createUser('Configured');
		const other = await createUser('Other');
		await onlyAdmins(other);
		setConfiguredAdminEmailForTests(await emailOf(configured));

		expect(await ensureConfiguredAdmin()).toBe(true);
		expect(await ensureConfiguredAdmin(configured)).toBe(false);
		const [row] = await db.select().from(admin).where(eq(admin.userId, configured));
		expect(row.source).toBe('configuration');
		expect((await lastAction(configured)).actorId).toBeNull();
		await expect(removeAdmin(other, configured)).rejects.toMatchObject({ code: 'configured' });

		await db.insert(admin).values({ userId: await createUser('Third'), source: 'admin' });
		sentMails.length = 0;
		await removeAdmin(configured, other);
		expect(await isAdmin(other)).toBe(false);
		expect(sentMails.map((m) => m.to)).toContain(await emailOf(other));
	});

	it('adds the configured admin when it signs in after the start', async () => {
		const later = await createUser('Later');
		await onlyAdmins(await createUser('Existing'));
		setConfiguredAdminEmailForTests(await emailOf(later));
		expect(await ensureConfiguredAdmin(await createUser('Someone else'))).toBe(false);
		expect(await ensureConfiguredAdmin(later)).toBe(true);
		expect(await isAdmin(later)).toBe(true);
	});

	it('writes the admin email in both languages without em dashes', () => {
		for (const locale of ['en', 'pt-pt'] as const) {
			for (const change of ['added', 'removed'] as const) {
				const mail = adminChangeEmail(
					{ change, email: 'new@example.test', actorEmail: 'boss@example.test' },
					locale
				);
				expect(mail.subject).toContain('new@example.test');
				expect(mail.text).toContain('/settings/admin');
				expect(mail.text).not.toContain('—');
			}
		}
		const byConfig = adminChangeEmail(
			{ change: 'added', email: 'new@example.test', actorEmail: null },
			'en'
		);
		expect(byConfig.text).toContain('configuration');
	});
});

describe('limits', () => {
	it('never apply to admins, and NO_LIMITS removes them for everyone', async () => {
		const person = await createUser('Person');
		const boss = await createUser('Boss');
		await onlyAdmins(boss);
		await db.insert(note).values({ ownerId: person, path: 'a.md', content: 'x' });
		await db.insert(note).values({ ownerId: boss, path: 'a.md', content: 'x' });

		await expect(assertCanCreateNote(person)).rejects.toThrow();
		await expect(assertCanCreateNote(boss)).resolves.toBeUndefined();
		const bossPlan = await getPlan(boss);
		expect(bossPlan).toMatchObject({ id: 'free', noteLimit: null, unlimited: 'admin' });
		expect(bossPlan!.limits).toMatchObject({
			assistants: null,
			storageBytes: null,
			historyDays: null
		});

		// NO_LIMITS=on.
		setNoLimitsForTests(true);
		expect(await getPlan(person)).toMatchObject({ noteLimit: null, unlimited: 'everyone' });
		await expect(assertCanCreateNote(person)).resolves.toBeUndefined();

		setNoLimitsForTests(false);
		await expect(assertCanCreateNote(person)).rejects.toThrow();
	});

	it('a plan set by hand lasts until its end date, then the default plan applies', async () => {
		const person = await createUser('Person');
		const boss = await createUser('Boss');
		const ends = new Date(Date.now() + 86_400_000);
		await setPlanByAdmin(boss, person, 'personal', ends);

		const now = await getPlan(person);
		expect(now).toMatchObject({ id: 'personal', byAdmin: true, noteLimit: null });
		expect(now!.endsAt?.getTime()).toBe(ends.getTime());
		const after = await getPlan(person, db, new Date(ends.getTime() + 1000));
		expect(after).toMatchObject({ id: 'free', endsAt: null, byAdmin: false });

		const [row] = await db.select().from(userPlan).where(eq(userPlan.userId, person));
		expect(row.planSetBy).toBe(boss);
		expect((await lastAction(person)).details).toEqual({
			plan: 'personal',
			endsAt: ends.toISOString()
		});
		await expect(setPlanByAdmin(boss, person, 'nope', null)).rejects.toThrow();
	});
});

describe('accounts', () => {
	it('find by part of the email, never a team space', async () => {
		const id = await createUser('Found');
		const email = await emailOf(id);
		const found = await searchAccounts(email.slice(2, 20).toUpperCase());
		expect(found.map((f) => f.id)).toContain(id);
		expect(await searchAccounts('%')).toEqual(expect.any(Array));
		expect(await searchAccounts('   ')).toEqual([]);
	});

	it('suspends without deleting and reactivates, never an admin', async () => {
		const boss = await createUser('Boss');
		const person = await createUser('Person');
		await onlyAdmins(boss);
		await db.insert(note).values({ ownerId: person, path: 'kept.md', content: 'kept' });

		await suspendAccount(boss, person);
		await suspendAccount(boss, person);
		expect(await isSuspended(person)).toBe(true);
		expect((await accountCard(person))!.suspendedAt).toBeInstanceOf(Date);
		expect((await lastAction(person)).action).toBe('account_suspended');
		await expect(suspendAccount(person, boss)).rejects.toMatchObject({ code: 'admin_account' });

		await reactivateAccount(boss, person);
		expect(await isSuspended(person)).toBe(false);
		expect((await lastAction(person)).action).toBe('account_reactivated');
		expect(await db.select().from(note).where(eq(note.ownerId, person))).toHaveLength(1);
	});

	it('ends every session and revokes every connection, with counts in the log', async () => {
		const boss = await createUser('Boss');
		const person = await createUser('Person');
		for (let i = 0; i < 2; i++) {
			await db.insert(session).values({
				id: randomUUID(),
				token: randomUUID(),
				userId: person,
				expiresAt: new Date(Date.now() + 3_600_000),
				updatedAt: new Date()
			});
		}
		await createApiToken({ userId: person, name: 'T', access: 'write', folderIds: 'all' });

		expect(await endSessions(boss, person)).toBe(2);
		expect(await db.select().from(session).where(eq(session.userId, person))).toEqual([]);
		expect((await lastAction(person)).details).toEqual({ sessions: 2 });

		expect(await revokeConnections(boss, person)).toBe(1);
		const live = await db
			.select()
			.from(connection)
			.where(and(eq(connection.userId, person), eq(connection.status, 'active')));
		expect(live).toEqual([]);
		expect((await lastAction(person)).details).toEqual({ connections: 1 });
	});

	it('deletes on request with the typed email, logging no email or id, and shows the refusals', async () => {
		const boss = await createUser('Boss');
		const person = await createUser('Person');
		await onlyAdmins(boss);
		await expect(deleteAccountByAdmin(boss, person, 'wrong@example.test')).rejects.toMatchObject({
			code: 'email_mismatch'
		});
		expect(await accountCard(person)).not.toBeNull();

		await deleteAccountByAdmin(boss, person, ` ${(await emailOf(person)).toUpperCase()} `);
		expect(await accountCard(person)).toBeNull();
		expect(await lastAction(person)).toBeUndefined();
		const [row] = await db
			.select()
			.from(adminAction)
			.where(and(eq(adminAction.actorId, boss), eq(adminAction.action, 'account_deleted')));
		expect(row).toMatchObject({
			targetUserId: null,
			details: { deletedAccount: true, notes: 0, connections: 0 }
		});
		const log = await adminLog();
		expect(log.rows.find((r) => r.id === row.id)).toMatchObject({
			targetEmail: null,
			targetDeleted: true,
			actorEmail: (await emailOf(boss)).toLowerCase()
		});

		const err = await deleteAccountByAdmin(boss, boss, await emailOf(boss)).catch(
			(e: unknown) => e
		);
		expect(err).toBeInstanceOf(AccountActionRefused);
		expect((err as AccountActionRefused).codes).toEqual(['instance_admin']);
	});

	it('says how many folders and people a deletion takes from others, and then deletes them', async () => {
		const boss = await createUser('Boss');
		const person = await createUser('Person');
		const guest = await createUser('Guest');
		await onlyAdmins(boss);
		expect((await accountCard(person))!.sharedFolders).toBeNull();
		const [f] = await db.insert(folder).values({ ownerId: person, path: 'Shared' }).returning();
		await db.insert(share).values({
			folderId: f.id,
			ownerId: person,
			granteeEmail: await emailOf(guest),
			granteeId: guest,
			access: 'read',
			status: 'accepted',
			mountName: 'Shared'
		});
		expect((await accountCard(person))!.sharedFolders).toBe(
			'Deleting it also deletes 1 folder that 1 other person accepted, with what they wrote there.'
		);
		await deleteAccountByAdmin(boss, person, await emailOf(person));
		expect(await db.select().from(share).where(eq(share.folderId, f.id))).toEqual([]);
	});
});

describe('the admin log', () => {
	it('pages by 10, newest first, older and newer from a row, nothing past either end', async () => {
		await db.delete(adminAction);
		const base = Date.now() - 3_600_000;
		// 25 rows, one a second, and two at the same moment (the id breaks the tie).
		const values = Array.from({ length: 25 }, (_, i) => ({
			action: 'sessions_ended',
			details: { sessions: i },
			at: new Date(base + (i === 24 ? 23 : i) * 1000)
		}));
		await db.insert(adminAction).values(values);
		const order = (await db.select().from(adminAction))
			.sort((a, b) => b.at.getTime() - a.at.getTime() || (b.id < a.id ? -1 : 1))
			.map((r) => r.id);

		const first = await adminLog();
		expect(first.rows.map((r) => r.id)).toEqual(order.slice(0, 10));
		expect(first.newer).toBeNull();
		expect(first.older).toBe(order[9]);

		const second = await adminLog({ older: first.older! });
		expect(second.rows.map((r) => r.id)).toEqual(order.slice(10, 20));
		expect(second.newer).toBe(order[10]);

		const last = await adminLog({ older: second.older! });
		expect(last.rows.map((r) => r.id)).toEqual(order.slice(20));
		expect(last.older).toBeNull();

		const back = await adminLog({ newer: last.newer! });
		expect(back.rows.map((r) => r.id)).toEqual(order.slice(10, 20));
		const top = await adminLog({ newer: back.newer! });
		expect(top.rows.map((r) => r.id)).toEqual(order.slice(0, 10));
		expect(top.newer).toBeNull();

		// A cursor that is no row, or no id at all, is the first page.
		expect((await adminLog({ older: randomUUID() })).rows[0].id).toBe(order[0]);
		expect((await adminLog({ older: 'nope' })).rows[0].id).toBe(order[0]);
	});
});

describe('a suspended account', () => {
	const site = (path: string, method = 'GET') => suspendedAnswer({ path, method });

	it('reaches only the notice, the export and signing out on the site', () => {
		expect(site('/suspended')).toBe('pass');
		expect(site('/export/notebook.zip', 'POST')).toBe('pass');
		expect(site('/export/note/Plan.md')).toBe('pass');
		expect(site('/logout', 'POST')).toBe('pass');
		expect(site('/api/auth/sign-out', 'POST')).toBe('pass');
		expect(site('/api/auth/get-session')).toBe('pass');
		// Pages lead to the notice.
		expect(site('/notes')).toBe('notice');
		expect(site('/settings/connections')).toBe('notice');
		expect(site('/')).toBe('notice');
	});

	it('still unsubscribes from emails with the link in them', () => {
		expect(site('/email/unsubscribe/some-token', 'POST')).toBe('pass');
		expect(site('/email/unsubscribe/some-token')).toBe('pass');
	});

	it('is sent to the notice, never an error, by a site action or form post', () => {
		expect(site('/notes/Plan.md', 'POST')).toBe('notice');
		expect(site('/settings/connections', 'POST')).toBe('notice');
	});

	it('cannot import', () => {
		expect(site('/settings/data', 'POST')).toBe('notice');
	});

	it('cannot share', () => {
		expect(site('/folder/Projects', 'POST')).toBe('notice');
		expect(site('/settings/sharing', 'POST')).toBe('notice');
	});

	it('cannot use the connector or Better Auth routes that change things', () => {
		expect(site('/mcp', 'POST')).toBe('forbidden');
		expect(site('/mcp')).toBe('forbidden');
		expect(site('/api/auth/passkey/generate-register-options')).toBe('forbidden');
		expect(site('/api/auth/oauth2/authorize')).toBe('forbidden');
		expect(site('/api/auth/oauth2/consent', 'POST')).toBe('forbidden');
	});

	it('gets 403 from the MCP endpoint with an API token', async () => {
		const person = await createUser('Token owner');
		const { token } = await createApiToken({
			userId: person,
			name: 'Agent',
			access: 'write',
			folderIds: 'all'
		});
		const { POST } = await import('../../../routes/mcp/+server');
		const call = () =>
			POST({
				request: new Request('http://localhost/mcp', {
					method: 'POST',
					headers: {
						authorization: `Bearer ${token}`,
						'content-type': 'application/json',
						accept: 'application/json, text/event-stream'
					},
					body: JSON.stringify({
						jsonrpc: '2.0',
						id: 1,
						method: 'initialize',
						params: {
							protocolVersion: '2025-06-18',
							capabilities: {},
							clientInfo: { name: 'test', version: '1' }
						}
					})
				})
			} as Parameters<typeof POST>[0]);

		expect((await call()).status).toBe(200);
		await db.insert(userSuspension).values({ userId: person });
		const refused = await call();
		expect(refused.status).toBe(403);
		expect(await refused.json()).toMatchObject({ error: { code: -32003 } });
		await db.delete(userSuspension).where(inArray(userSuspension.userId, [person]));
		expect((await call()).status).toBe(200);
	});
});
