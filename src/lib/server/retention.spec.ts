import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import {
	connection,
	connectionChange,
	connectionUsage,
	deletedAccount,
	emailFailure,
	folderChange,
	rateLimit,
	session,
	stripeEvent,
	verification
} from '#lib/server/db/schema.ts';
import { runEmailTick } from '#lib/server/emails/engine.ts';
import { ACTIVITY_DAYS } from '#lib/server/notes/history.ts';
import { DELETED_ACCOUNT_DAYS, pruneExpired } from './retention';

const MINUTE = 60_000;
const at = (now: Date, minutes: number) => new Date(now.getTime() + minutes * MINUTE);

let userId: string;
beforeEach(async () => {
	userId = await createUser();
});

async function addSession(expiresAt: Date): Promise<string> {
	const id = randomUUID();
	await db.insert(session).values({
		id,
		token: randomUUID(),
		userId,
		expiresAt,
		updatedAt: new Date(),
		ipAddress: '203.0.113.7',
		userAgent: 'Test browser'
	});
	return id;
}

async function addVerification(expiresAt: Date): Promise<string> {
	const id = randomUUID();
	await db
		.insert(verification)
		.values({ id, identifier: randomUUID(), value: '{"email":"ana@example.test"}', expiresAt });
	return id;
}

async function addCounter(resetAt: Date): Promise<string> {
	const key = `signin_ip:${randomUUID()}`;
	await db.insert(rateLimit).values({ key, count: 1, resetAt });
	return key;
}

async function sessionsLeft(ids: string[]): Promise<string[]> {
	const rows = await db.select({ id: session.id }).from(session).where(inArray(session.id, ids));
	return rows.map((r) => r.id).sort();
}

async function verificationsLeft(ids: string[]): Promise<string[]> {
	const rows = await db
		.select({ id: verification.id })
		.from(verification)
		.where(inArray(verification.id, ids));
	return rows.map((r) => r.id).sort();
}

async function countersLeft(keys: string[]): Promise<string[]> {
	const rows = await db
		.select({ key: rateLimit.key })
		.from(rateLimit)
		.where(inArray(rateLimit.key, keys));
	return rows.map((r) => r.key).sort();
}

describe('expired rows', () => {
	it('deletes sessions, verifications and request counters whose time is over, and nothing else', async () => {
		const now = new Date();
		const endedSession = await addSession(at(now, -1));
		const openSession = await addSession(at(now, 7 * 24 * 60));
		const endedLink = await addVerification(at(now, -1));
		const liveLink = await addVerification(at(now, 5));
		const endedCounter = await addCounter(at(now, -1));
		const liveCounter = await addCounter(at(now, 15));

		const pruned = await pruneExpired(now);

		expect(pruned.sessions).toBeGreaterThanOrEqual(1);
		expect(pruned.verifications).toBeGreaterThanOrEqual(1);
		expect(pruned.rateLimits).toBeGreaterThanOrEqual(1);
		expect(await sessionsLeft([endedSession, openSession])).toEqual([openSession]);
		expect(await verificationsLeft([endedLink, liveLink])).toEqual([liveLink]);
		expect(await countersLeft([endedCounter, liveCounter])).toEqual([liveCounter]);
	});

	it('counts what it deleted', async () => {
		const now = new Date();
		await Promise.all([addSession(at(now, -2)), addSession(at(now, -1))]);
		await Promise.all([addCounter(at(now, -2)), addCounter(at(now, -1))]);

		const pruned = await pruneExpired(now);

		expect(pruned.sessions).toBeGreaterThanOrEqual(2);
		expect(pruned.rateLimits).toBeGreaterThanOrEqual(2);
	});

	it('ends request counters by the database clock, as the limiter does', async () => {
		const now = new Date();
		const live = await addCounter(at(now, 15));
		const ended = await addCounter(at(now, -1));

		// An app clock an hour ahead does not end a counter whose window the database still counts.
		await pruneExpired(at(now, 60));

		expect(await countersLeft([live, ended])).toEqual([live]);
	});

	it('deletes email send failures older than their retention window', async () => {
		const now = new Date();
		const [old] = await db
			.insert(emailFailure)
			.values({ kind: 'A1', errorClass: 'EAUTH', at: at(now, -31 * 24 * 60) })
			.returning({ id: emailFailure.id });
		const [recent] = await db
			.insert(emailFailure)
			.values({ kind: 'A1', smtpCode: 550, errorClass: 'EENVELOPE', at: at(now, -29 * 24 * 60) })
			.returning({ id: emailFailure.id });

		const pruned = await pruneExpired(now);

		expect(pruned.emailFailures).toBeGreaterThanOrEqual(1);
		const left = await db
			.select({ id: emailFailure.id })
			.from(emailFailure)
			.where(inArray(emailFailure.id, [old.id, recent.id]));
		expect(left.map((r) => r.id)).toEqual([recent.id]);
	});

	it("deletes a connection's daily counts, access changes and folder changes older than the activity view shows", async () => {
		const now = new Date();
		const [conn] = await db
			.insert(connection)
			.values({ userId, name: 'Claude', kind: 'oauth', access: 'read', allFolders: true })
			.returning({ id: connection.id });
		const day = (minutes: number) => at(now, minutes).toISOString().slice(0, 10);
		await db.insert(connectionUsage).values([
			{ connectionId: conn.id, day: day(-(ACTIVITY_DAYS + 1) * 24 * 60), reads: 3 },
			{ connectionId: conn.id, day: day(-(ACTIVITY_DAYS - 1) * 24 * 60), reads: 2 }
		]);
		const [old, recent] = await db
			.insert(connectionChange)
			.values([
				{
					connectionId: conn.id,
					access: 'write',
					createdAt: at(now, -(ACTIVITY_DAYS * 24 + 1) * 60)
				},
				{
					connectionId: conn.id,
					access: 'read',
					createdAt: at(now, -(ACTIVITY_DAYS * 24 - 1) * 60)
				}
			])
			.returning({ id: connectionChange.id });
		await db.insert(folderChange).values(
			[ACTIVITY_DAYS * 24 + 1, ACTIVITY_DAYS * 24 - 1].map((hours) => ({
				ownerId: userId,
				kind: 'created' as const,
				path: `${hours} hours`,
				createdAt: at(now, -hours * 60)
			}))
		);

		const pruned = await pruneExpired(now);

		expect(pruned.connectionUsage).toBeGreaterThanOrEqual(1);
		expect(pruned.connectionChanges).toBeGreaterThanOrEqual(1);
		expect(pruned.folderChanges).toBeGreaterThanOrEqual(1);
		const folders = await db
			.select({ path: folderChange.path })
			.from(folderChange)
			.where(eq(folderChange.ownerId, userId));
		expect(folders).toEqual([{ path: `${ACTIVITY_DAYS * 24 - 1} hours` }]);
		const usage = await db
			.select({ day: connectionUsage.day })
			.from(connectionUsage)
			.where(eq(connectionUsage.connectionId, conn.id));
		expect(usage.map((r) => r.day)).toEqual([day(-(ACTIVITY_DAYS - 1) * 24 * 60)]);
		const changes = await db
			.select({ id: connectionChange.id })
			.from(connectionChange)
			.where(inArray(connectionChange.id, [old.id, recent.id]));
		expect(changes.map((r) => r.id)).toEqual([recent.id]);
	});

	it('deletes the hash of a deleted account once no backup can hold it', async () => {
		const now = new Date();
		const old = randomUUID();
		const recent = randomUUID();
		await db.insert(deletedAccount).values([
			{ idHash: old, deletedAt: at(now, -(DELETED_ACCOUNT_DAYS * 24 + 1) * 60) },
			{ idHash: recent, deletedAt: at(now, -(DELETED_ACCOUNT_DAYS * 24 - 1) * 60) }
		]);

		const pruned = await pruneExpired(now);

		expect(pruned.deletedAccounts).toBeGreaterThanOrEqual(1);
		const left = await db
			.select({ idHash: deletedAccount.idHash })
			.from(deletedAccount)
			.where(inArray(deletedAccount.idHash, [old, recent]));
		expect(left.map((r) => r.idHash)).toEqual([recent]);
	});

	it('deletes the ids of handled Stripe events after 90 days', async () => {
		const now = new Date();
		const old = `evt_old_${randomUUID()}`;
		const recent = `evt_recent_${randomUUID()}`;
		await db.insert(stripeEvent).values([
			{ id: old, type: 'invoice.paid', processedAt: at(now, -(90 * 24 + 1) * 60) },
			{ id: recent, type: 'invoice.paid', processedAt: at(now, -(90 * 24 - 1) * 60) }
		]);

		await pruneExpired(now);

		const left = await db
			.select({ id: stripeEvent.id })
			.from(stripeEvent)
			.where(inArray(stripeEvent.id, [old, recent]));
		expect(left.map((r) => r.id)).toEqual([recent]);
	});

	it('runs in every tick of the scheduler, but not in a tick for one person', async () => {
		const now = new Date();
		const ended = await addSession(at(now, -1));
		const counter = await addCounter(at(now, -1));

		await runEmailTick(at(now, 1), userId);
		expect(await sessionsLeft([ended])).toEqual([ended]);
		expect(await countersLeft([counter])).toEqual([counter]);

		await runEmailTick(now);
		expect(await sessionsLeft([ended])).toEqual([]);
		expect(await countersLeft([counter])).toEqual([]);
	});
});
