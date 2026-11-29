import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logger } from '#lib/server/logger.ts';
import { createUser } from '../../../../tests/helpers/users';
import { db } from '#lib/server/db/index.ts';
import { admin, adminAction, instance, user, userSuspension } from '#lib/server/db/schema.ts';
import { setPlansConfigForTests } from '#lib/server/plans/config.ts';
import { actions } from '../../../routes/settings/admin/+page.server';
import {
	addAdmin,
	ensureConfiguredAdmin,
	isAdmin,
	isConfiguredAdmin,
	mayChangeInstanceSettings,
	removeAdmin,
	setConfiguredAdminEmailForTests
} from './admins';
import { suspendAccount } from './accounts';
import { adminLog } from './log';
import { isSuspended } from './suspension';

async function emailOf(id: string): Promise<string> {
	return (await db.select({ e: user.email }).from(user).where(eq(user.id, id)))[0].e;
}

async function onlyAdmins(...ids: string[]): Promise<void> {
	await db.delete(admin);
	if (ids.length) await db.insert(admin).values(ids.map((userId) => ({ userId, source: 'admin' })));
}

beforeEach(() => setPlansConfigForTests(null));
afterEach(() => {
	setPlansConfigForTests(undefined);
	setConfiguredAdminEmailForTests(undefined);
});
afterAll(() => db.delete(admin));

describe('the configured admin', () => {
	it('matches the exact ASCII address in any case, and no look-alike', () => {
		setConfiguredAdminEmailForTests('Admin.kelvin@example.test');
		expect(isConfiguredAdmin('ADMIN.KELVIN@example.test')).toBe(true);
		expect(isConfiguredAdmin(' admin.kelvin@example.test ')).toBe(true);
		// The Kelvin sign (U+212A) lower-cases to an ASCII k.
		expect(isConfiguredAdmin('admin.Kelvin@example.test')).toBe(false);
		expect(isConfiguredAdmin('admin.kelvin@example.test.')).toBe(false);
	});

	it('never makes the look-alike account an admin, whichever way it is looked up', async () => {
		const lookalike = randomUUID();
		const address = `kelvin-${lookalike}@example.test`;
		await db.insert(user).values({
			id: lookalike,
			name: 'Look-alike',
			email: address.replace('k', 'K'),
			emailVerified: true
		});
		setConfiguredAdminEmailForTests(address);
		await onlyAdmins(await createUser('Existing'));

		expect(await ensureConfiguredAdmin()).toBe(false);
		expect(await ensureConfiguredAdmin(lookalike)).toBe(false);
		expect(await isAdmin(lookalike)).toBe(false);

		const real = randomUUID();
		await db.insert(user).values({ id: real, name: 'Real', email: address, emailVerified: true });
		expect(await ensureConfiguredAdmin()).toBe(true);
		expect(await isAdmin(real)).toBe(true);
		expect(await isAdmin(lookalike)).toBe(false);
	});
});

describe('suspension and admins', () => {
	it('does not make a suspended account an admin', async () => {
		const boss = await createUser('Boss');
		const person = await createUser('Person');
		await onlyAdmins(boss);
		await suspendAccount(boss, person);
		await expect(addAdmin(boss, await emailOf(person))).rejects.toMatchObject({
			code: 'suspended'
		});
		expect(await isAdmin(person)).toBe(false);
	});

	it('never leaves an account both admin and suspended, when the two race', async () => {
		const boss = await createUser('Boss');
		await onlyAdmins(boss);
		for (let i = 0; i < 8; i++) {
			const person = await createUser(`Person ${i}`);
			await Promise.allSettled([
				addAdmin(boss, await emailOf(person)),
				suspendAccount(boss, person)
			]);
			expect((await isAdmin(person)) && (await isSuspended(person))).toBe(false);
			await db.delete(userSuspension).where(eq(userSuspension.userId, person));
			await db.delete(admin).where(eq(admin.userId, person));
		}
	});
});

describe('the configured admin, suspended', () => {
	it('is not made an admin, at start or on sign-in, and the warning names the id only', async () => {
		const person = await createUser('Suspended configured');
		const email = await emailOf(person);
		await onlyAdmins(await createUser('Existing'));
		await db.insert(userSuspension).values({ userId: person });
		setConfiguredAdminEmailForTests(email);
		const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
		try {
			expect(await ensureConfiguredAdmin()).toBe(false);
			expect(await ensureConfiguredAdmin(person)).toBe(false);
			expect(await isAdmin(person)).toBe(false);
			expect(warn).toHaveBeenCalledTimes(2);
			expect(warn.mock.calls[0][0]).toEqual({ userId: person });
			expect(JSON.stringify(warn.mock.calls)).not.toContain(email);

			await db.delete(userSuspension).where(eq(userSuspension.userId, person));
			expect(await ensureConfiguredAdmin()).toBe(true);
			expect(await isAdmin(person)).toBe(true);
		} finally {
			warn.mockRestore();
			await db.delete(adminAction).where(eq(adminAction.targetUserId, person));
			await db.delete(admin).where(eq(admin.userId, person));
		}
	});
});

describe('who acted, in the admin log', () => {
	it('says the configuration only when it acted, never for a deleted admin', async () => {
		const configured = await createUser('Configured');
		const removed = await createUser('Removed');
		const gone = await createUser('Gone');
		await onlyAdmins(gone, removed);
		setConfiguredAdminEmailForTests(await emailOf(configured));
		expect(await ensureConfiguredAdmin()).toBe(true);
		// The admin the configuration made, then no longer named by it, is removed by an admin
		// whose account is then deleted: the row keeps source `configuration` and no actor.
		setConfiguredAdminEmailForTests(null);
		await removeAdmin(gone, configured);
		await db.delete(user).where(eq(user.id, gone));

		const rows = (await adminLog()).rows.filter((r) => r.targetUserId === configured);
		const added = rows.find((r) => r.action === 'admin_added')!;
		const removal = rows.find((r) => r.action === 'admin_removed')!;
		expect(added).toMatchObject({ byConfiguration: true, actorEmail: null });
		expect(added.details).toMatchObject({ source: 'configuration', by: 'configuration' });
		expect(removal.details).toMatchObject({ source: 'configuration' });
		expect(removal).toMatchObject({ byConfiguration: false, actorEmail: null });
		await db.delete(adminAction).where(eq(adminAction.targetUserId, configured));
	});
});

describe('the installation settings of a self-hosted install', () => {
	/** Only the admin ADMIN_EMAIL names and the setup wizard's admin may change them. */
	it('are for the configured admin and the first-setup admin, not for other admins', async () => {
		const setup = await createUser('Setup');
		const configured = await createUser('Configured');
		const other = await createUser('Other');
		await onlyAdmins(setup, configured, other);
		await db.insert(instance).values({ id: 1 }).onConflictDoNothing();
		await db.update(instance).set({ adminUserId: setup }).where(eq(instance.id, 1));
		setConfiguredAdminEmailForTests(await emailOf(configured));

		expect(await mayChangeInstanceSettings(setup)).toBe(true);
		expect(await mayChangeInstanceSettings(configured)).toBe(true);
		expect(await mayChangeInstanceSettings(other)).toBe(false);
	});

	it('answer 403 to the settings and test-email actions of any other admin', async () => {
		const other = await createUser('Other');
		await onlyAdmins(other);
		setConfiguredAdminEmailForTests(null);
		await db.insert(instance).values({ id: 1 }).onConflictDoNothing();
		await db.update(instance).set({ adminUserId: null }).where(eq(instance.id, 1));
		const event = {
			request: new Request('http://localhost/settings/admin', {
				method: 'POST',
				body: new URLSearchParams({ appName: 'x' })
			}),
			locals: { user: { id: other }, session: { createdAt: new Date() } }
		};
		for (const name of ['settings', 'testEmail'] as const) {
			await expect(actions[name](event as never)).rejects.toMatchObject({ status: 403 });
		}
	});
});
