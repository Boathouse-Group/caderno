import { randomUUID } from 'node:crypto';
import { isRedirect } from '@sveltejs/kit';
import { desc, eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createUser } from '../../../../../tests/helpers/users';
import { sessionHeaders } from '../../../../../tests/helpers/auth';
import { failingMail, sentMails } from '../../../../../tests/setup/mail';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { db } from '#lib/server/db/index.ts';
import {
	admin,
	adminAction,
	connection,
	folder,
	note,
	session,
	share,
	team,
	teamMember,
	user
} from '#lib/server/db/schema.ts';
import { accountDeletedEmail, ownDeletionPreview } from '#lib/server/account/deletion.ts';
import { adminLog } from '#lib/server/admin/log.ts';
import { TEAM_OWNER_EMAIL_DOMAIN, TEAM_OWNER_ID_PREFIX } from '#lib/server/teams/state.ts';
import { actions } from './+page.server';

// Better Auth clears its session cookie on the request event.
vi.mock('$app/server', () => ({
	getRequestEvent: () => ({
		cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
	})
}));

beforeEach(() => overwriteGetLocale(() => 'en'));

async function person(): Promise<{ id: string; email: string; headers: Headers }> {
	const id = await createUser('Ana');
	const [row] = await db.select({ email: user.email }).from(user).where(eq(user.id, id));
	return { id, email: row.email, headers: await sessionHeaders(id) };
}

/** Posts the deletion as the page does, with the session's age in minutes. */
async function post(
	who: { id: string; email: string; headers: Headers },
	fields: Record<string, string>,
	ageMinutes = 2
): Promise<
	{ status?: number; data?: Record<string, unknown>; location?: string } & Record<string, unknown>
> {
	const request = new Request('http://localhost/settings/data/delete?/deleteAccount', {
		method: 'POST',
		headers: new Headers({
			...Object.fromEntries(who.headers),
			'content-type': 'application/x-www-form-urlencoded'
		}),
		body: new URLSearchParams(fields)
	});
	const locals = {
		user: { id: who.id, email: who.email },
		session: { createdAt: new Date(Date.now() - ageMinutes * 60_000) },
		clientIp: '203.0.113.9'
	};
	try {
		return (await actions.deleteAccount({
			request,
			locals,
			url: new URL(request.url)
		} as never)) as never;
	} catch (err) {
		if (isRedirect(err)) return { location: err.location };
		throw err;
	}
}

const exists = async (id: string) =>
	(await db.select({ id: user.id }).from(user).where(eq(user.id, id))).length === 1;

describe('deleting your own account in the settings', () => {
	it('needs a recent sign-in, the right email and the second question, and changes nothing before', async () => {
		const ana = await person();
		const old = await post(ana, { email: ana.email, confirmed: 'yes' }, 60);
		expect(old).toMatchObject({ status: 403, data: { reauth: true } });

		const wrong = await post(ana, { email: `x${ana.email}`, confirmed: 'yes' });
		expect(wrong).toMatchObject({ status: 400, data: { error: 'email_mismatch' } });

		// Without scripts the first post asks the second question as a step of the page.
		const first = await post(ana, { email: ana.email.toUpperCase(), confirmed: '' });
		expect(first).toEqual({ confirm: { email: ana.email } });
		expect(await exists(ana.id)).toBe(true);
	});

	it('deletes everything, ends the sessions and the connections, logs counts only and sends the email', async () => {
		const ana = await person();
		const [f] = await db.insert(folder).values({ ownerId: ana.id, path: 'Projects' }).returning();
		await db.insert(note).values({ ownerId: ana.id, path: 'Projects/Plan.md', content: '# Plan' });
		await db.insert(connection).values({
			userId: ana.id,
			name: 'Claude',
			kind: 'api_token',
			access: 'write',
			allFolders: true
		});
		expect(await ownDeletionPreview(ana)).toEqual({
			notes: 1,
			folders: 1,
			connections: 1,
			teamEvents: 0,
			refusals: []
		});
		const before = sentMails.length;

		const answer = await post(ana, { email: ana.email, confirmed: 'yes' });
		expect(answer).toEqual({ location: '/account-deleted' });

		expect(await exists(ana.id)).toBe(false);
		expect(await db.select().from(session).where(eq(session.userId, ana.id))).toEqual([]);
		expect(await db.select().from(connection).where(eq(connection.userId, ana.id))).toEqual([]);
		expect(await db.select().from(folder).where(eq(folder.id, f.id))).toEqual([]);

		const [row] = await db
			.select()
			.from(adminAction)
			.where(eq(adminAction.action, 'account_deleted'))
			.orderBy(desc(adminAction.at))
			.limit(1);
		expect(row).toMatchObject({
			actorId: null,
			targetUserId: null,
			details: { by: 'owner', deletedAccount: true, notes: 1, connections: 1 }
		});
		expect(JSON.stringify(row.details)).not.toContain(ana.email);
		expect(JSON.stringify(row.details)).not.toContain(ana.id);
		expect((await adminLog()).rows.find((r) => r.id === row.id)).toMatchObject({
			byOwner: true,
			targetDeleted: true,
			actorEmail: null
		});

		const mail = sentMails.slice(before).find((m) => m.to === ana.email);
		expect(mail?.subject).toMatch(/account was deleted$/);
		expect(mail?.text).toContain('Lisbon time');
	});

	it('sends a second post of the same form to the goodbye page, with no second email', async () => {
		const ana = await person();
		const before = sentMails.length;
		expect(await post(ana, { email: ana.email, confirmed: 'yes' })).toEqual({
			location: '/account-deleted'
		});
		const mails = sentMails.slice(before).filter((m) => m.to === ana.email).length;
		expect(mails).toBe(1);

		// The account is gone when the second post reaches the deletion.
		expect(await post(ana, { email: ana.email, confirmed: 'yes' })).toEqual({
			location: '/account-deleted'
		});
		expect(sentMails.slice(before).filter((m) => m.to === ana.email)).toHaveLength(mails);
	});

	it('goes on when the email does not go, and the page leaves out the email line', async () => {
		const ana = await person();
		failingMail.add(ana.email);
		try {
			expect(await post(ana, { email: ana.email, confirmed: 'yes' })).toEqual({
				location: '/account-deleted?email=failed'
			});
			expect(await exists(ana.id)).toBe(false);
		} finally {
			failingMail.delete(ana.email);
		}
	});

	it('refuses the only admin of a team, with what to do, and changes nothing', async () => {
		const ana = await person();
		const ownerId = `${TEAM_OWNER_ID_PREFIX}${randomUUID()}`;
		await db.insert(user).values({
			id: ownerId,
			name: 'Team',
			email: `${ownerId.replace('_', '-')}@${TEAM_OWNER_EMAIL_DOMAIN}`
		});
		const [space] = await db.insert(folder).values({ ownerId, path: 'Team' }).returning();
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
		await db
			.insert(teamMember)
			.values({ teamId: t.id, userId: ana.id, role: 'admin', mountName: 'Equipa' });

		expect((await ownDeletionPreview(ana)).refusals).toEqual(['last_admin']);
		const answer = await post(ana, { email: ana.email, confirmed: 'yes' });
		expect(answer).toMatchObject({ status: 409, data: { refused: ['last_admin'] } });
		expect(await exists(ana.id)).toBe(true);
	});

	it('refuses an admin of the installation and an owner of folders others accepted', async () => {
		const ana = await person();
		const rui = await person();
		await db.insert(admin).values({ userId: ana.id, source: 'admin' });
		const [f] = await db.insert(folder).values({ ownerId: ana.id, path: 'Shared' }).returning();
		await db.insert(share).values({
			folderId: f.id,
			ownerId: ana.id,
			granteeEmail: rui.email,
			granteeId: rui.id,
			access: 'read',
			status: 'accepted',
			mountName: 'Shared'
		});
		try {
			const answer = await post(ana, { email: ana.email, confirmed: 'yes' });
			expect(answer).toMatchObject({
				status: 409,
				data: { refused: ['instance_admin', 'shared_folders'] }
			});
			expect(await exists(ana.id)).toBe(true);
		} finally {
			await db.delete(admin).where(eq(admin.userId, ana.id));
		}
	});

	it('refuses an email two accounts share when case is ignored', async () => {
		const ana = await person();
		const twin = randomUUID();
		await db.insert(user).values({ id: twin, name: 'Twin', email: ana.email.toUpperCase() });
		expect((await ownDeletionPreview(ana)).refusals).toEqual(['ambiguous']);
		const answer = await post(ana, { email: ana.email, confirmed: 'yes' });
		expect(answer).toMatchObject({ status: 409, data: { refused: ['ambiguous'] } });
		expect(await exists(ana.id)).toBe(true);
		expect(await exists(twin)).toBe(true);
	});
});

describe('the email that confirms the deletion', () => {
	it('says when, that access ended, and has no button', () => {
		const mail = accountDeletedEmail(new Date('2026-07-14T14:05:00Z'), 'en');
		expect(mail.text).toContain('14 July 2026 at 15:05 (Lisbon time)');
		expect(mail.text).toContain('Your assistants and tokens no longer have access');
		expect(mail.html).not.toContain('<a href');
		const pt = accountDeletedEmail(new Date('2026-07-14T14:05:00Z'), 'pt-pt');
		expect(pt.subject).toMatch(/foi apagada$/);
	});
});
