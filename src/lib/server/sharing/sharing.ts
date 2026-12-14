import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '#lib/server/db/index.ts';
import {
	connection,
	connectionFolder,
	favourite,
	folder,
	note,
	share,
	shareDecline,
	shareFormerName,
	team,
	teamMember,
	user
} from '#lib/server/db/schema.ts';
import {
	canBeMounted,
	fixedMountPath,
	fixedMountRoot,
	isFixedMountPath,
	isFreeOldPath,
	mountAt,
	mountKey,
	siteMountPath,
	type OldName
} from '#lib/notes/mount-path.ts';
import { assertNotSuspended } from '#lib/server/admin/suspension.ts';
import {
	charLength,
	isWithin,
	MAX_PATH_LENGTH,
	normalizeFolderPath,
	NoteError,
	type Scope
} from '#lib/server/notes/scope.ts';
import { assertCanShareFolder } from '#lib/server/plans/plans.ts';
import { isInSkillsFolder, SKILLS_FOLDER } from '#lib/server/skills/constants.ts';
import { isTeamOwnerEmail, teamState } from '#lib/server/teams/state.ts';
import type { TeamRole } from '#lib/teams.ts';
import { inOwnerFolders } from './lock.ts';

export type Share = typeof share.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Q = Pick<typeof db, 'select'>;

export class ShareError extends Error {
	constructor(
		readonly code: 'not_found' | 'self' | 'private' | 'overlap' | 'exists' | 'address',
		message: string
	) {
		super(message);
	}
}

/** A folder shared with the caller, as it appears in their notebook (`mountPath`). */
export interface Mount {
	shareId: string;
	mount: string;
	/** The path of the person's own folder that holds it, or null at the default place. */
	place: string | null;
	ownerId: string;
	ownerName: string;
	folderId: string;
	/** The folder's path in the owner's notebook. */
	folderPath: string;
	access: 'read' | 'write';
	/** An agent only reads it because a folder of the person's around it is protected (`mountsForScope`). */
	inProtected?: true;
	skillsAcceptedHash: string | null;
	/** The mount name in the fingerprint of the skills (`share.skillsMountName`), or `mount`. */
	skillsMount: string;
	/** Earlier names whose paths still lead here (`oldNames`). */
	old: OldName[];
	/** `team`: the space of the person's team (`shareId` is the team id). Its skills need no acceptance. */
	kind: 'share' | 'team';
	/** The person's role, in a team space. */
	teamRole?: TeamRole;
}

/** How a person is named to others: their name, or the part of their email before the @. */
export function displayName(name: string | null | undefined, email: string): string {
	return name?.trim() || email.split('@')[0];
}

function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}

/** The longest mount name, suffix included. */
export const MOUNT_NAME_MAX = 60;
/** The longest owner name inside a suffix: "Folder (Owner 2)". */
const SUFFIX_OWNER_MAX = 24;

/**
 * Text chosen by someone else reduced to a short, safe mount name: letters, digits, spaces,
 * hyphens, underscores, and dots that are not at either end. Everything else becomes a
 * space. Mount names reach every recipient's assistant, so they never carry punctuation
 * that reads as a sentence or as markup.
 */
export function safeMountName(text: string, max = MOUNT_NAME_MAX): string {
	const clean = (s: string) =>
		s
			.replace(/\s+/g, ' ')
			.trim()
			.replace(/^[.\s]+|[.\s]+$/g, '');
	const kept = clean(text.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} ._-]/gu, ' '));
	return clean([...kept].slice(0, Math.max(1, max)).join('')) || 'shared';
}

/** True for a name `freeMountName` could have chosen: the safe form, with an optional "(owner n)" suffix. */
export function isSafeMountName(name: string): boolean {
	if ([...name].length > MOUNT_NAME_MAX) return false;
	const suffix = name.match(/^(.*) \(([^()]*)\)$/u);
	const parts = suffix ? [suffix[1], suffix[2]] : [name];
	return parts.every((p) => p !== '' && safeMountName(p) === p);
}

/**
 * A mount name that is free among the person's mounts (shares and team space): the folder
 * name, then "(owner)", then a number, each in the safe form of `safeMountName`. An earlier name
 * that still opens another share is not free: the links and the assistant of the person would go
 * from one owner's folder to another's. A share can have its own earlier name again.
 */
export async function freeMountName(
	granteeId: string,
	folderName: string,
	ownerName: string,
	/** A team whose own mount does not count as taken: it is the one being renamed. */
	exceptTeamId?: string,
	/** A share whose own mount does not count as taken: it is the one being renamed. */
	exceptShareId?: string,
	/** Inside a transaction, its own connection: one more could wait for the pool with rows locked. */
	q: Q = db,
	/** Other names that are taken, as `mountKey` gives them. */
	alsoTaken: Iterable<string> = []
): Promise<string> {
	// Compared as mountKey: two names that differ only in case or Unicode form are the same mount.
	const [shares, teams] = await Promise.all([
		// One query: a rename makes the name it replaces an earlier one, and it is taken as either.
		q
			.select({
				id: share.id,
				m: share.mountName,
				status: share.status,
				old: shareFormerName.name,
				replacedAt: shareFormerName.replacedAt
			})
			.from(share)
			.leftJoin(shareFormerName, eq(shareFormerName.shareId, share.id))
			.where(eq(share.granteeId, granteeId)),
		q
			.select({ m: teamMember.mountName })
			.from(teamMember)
			.where(
				and(
					eq(teamMember.userId, granteeId),
					exceptTeamId ? ne(teamMember.teamId, exceptTeamId) : undefined
				)
			)
	]);
	const others = shares.filter((r) => r.id !== exceptShareId);
	const taken = new Set([...others, ...teams].map((r) => mountKey(r.m ?? '')));
	// Of two shares that had a name, it is the one's that had it last, as in `oldNames`.
	const lastHad = (name: string) =>
		Math.max(
			...shares
				.filter((r) => r.id === exceptShareId && r.old !== null && mountKey(r.old) === name)
				.map((r) => r.replacedAt!.getTime())
		);
	for (const { old, replacedAt, status } of others) {
		if (old === null || status !== 'accepted') continue;
		if (replacedAt!.getTime() >= lastHad(mountKey(old))) taken.add(mountKey(old));
	}
	for (const name of alsoTaken) taken.add(name);
	const owner = safeMountName(ownerName, SUFFIX_OWNER_MAX);
	// The folder part gives up its end so that the whole name, suffix included, stays short.
	const withSuffix = (label: string) =>
		`${safeMountName(folderName, MOUNT_NAME_MAX - [...label].length - 3)} (${label})`;
	const candidates = [safeMountName(folderName), withSuffix(owner)];
	for (const c of candidates) if (!taken.has(mountKey(c))) return c;
	for (let n = 2; ; n++) {
		const c = withSuffix(`${owner} ${n}`);
		if (!taken.has(mountKey(c))) return c;
	}
}

/**
 * Brings every stored mount name to the safe form (names chosen before the rule existed).
 * Runs at start; a name already safe is left as it is, so a second run changes nothing.
 */
export async function normalizeStoredMountNames(): Promise<number> {
	let changed = 0;
	const shares = await db
		.select({ s: share, path: folder.path, ownerName: user.name, ownerEmail: user.email })
		.from(share)
		.innerJoin(folder, eq(folder.id, share.folderId))
		.innerJoin(user, eq(user.id, share.ownerId))
		.where(sql`${share.mountName} is not null`);
	for (const r of shares) {
		if (!r.s.granteeId || isSafeMountName(r.s.mountName ?? '')) continue;
		const granteeId = r.s.granteeId;
		await retryOnMountClash(async () => {
			const mountName = await freeMountName(
				granteeId,
				r.s.mountName ?? r.path.split('/').at(-1) ?? r.path,
				displayName(r.ownerName, r.ownerEmail),
				undefined,
				r.s.id
			);
			await db.update(share).set({ mountName }).where(eq(share.id, r.s.id));
		});
		changed++;
	}
	const members = await db
		.select({
			teamId: teamMember.teamId,
			userId: teamMember.userId,
			mountName: teamMember.mountName
		})
		.from(teamMember);
	for (const m of members) {
		if (isSafeMountName(m.mountName)) continue;
		const mountName = await freeMountName(m.userId, m.mountName, m.mountName, m.teamId);
		await db
			.update(teamMember)
			.set({ mountName })
			.where(and(eq(teamMember.teamId, m.teamId), eq(teamMember.userId, m.userId)));
		changed++;
	}
	return changed;
}

function uniqueViolation(err: unknown): string | null {
	const e = err as {
		code?: string;
		constraint_name?: string;
		cause?: { code?: string; constraint_name?: string };
	};
	const source = e?.code === '23505' ? e : e?.cause?.code === '23505' ? e.cause : null;
	return source ? (source.constraint_name ?? 'unknown') : null;
}

/** Two shares to the same person at the same moment can pick the same name: pick again. */
export async function retryOnMountClash<T>(run: () => Promise<T>): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await run();
		} catch (err) {
			const constraint = uniqueViolation(err);
			if (constraint === 'share_folder_email_idx') {
				throw new ShareError('exists', 'This folder is already shared with this person');
			}
			if (constraint === null || attempt >= 3) throw err;
		}
	}
}

export interface NewShare {
	ownerId: string;
	folderId: string;
	email: string;
	access: 'read' | 'write';
}

/** After a decline, sharing the same folder with the same person again sends no email for this long. */
export const DECLINE_QUIET_DAYS = 30;
const DAY_MS = 24 * 3600 * 1000;

/** Whether the person declined this folder within the quiet period before `now`. */
export async function declinedRecently(
	folderId: string,
	email: string,
	now = new Date(),
	q: Pick<typeof db, 'select'> = db
): Promise<boolean> {
	const [row] = await q
		.select({ at: shareDecline.declinedAt })
		.from(shareDecline)
		.where(
			and(eq(shareDecline.folderId, folderId), eq(shareDecline.granteeEmail, normalizeEmail(email)))
		);
	return row !== undefined && now.getTime() - row.at.getTime() < DECLINE_QUIET_DAYS * DAY_MS;
}

/**
 * Shares a folder. The share waits for the recipient's answer (decision 0049): nothing of
 * it reaches their notebook or their assistant until they accept it. Without an account
 * it also waits for someone to sign up with that email. A folder the person declined can
 * be shared with them again; within the quiet period after the decline `notify` is false
 * and no email goes. It runs under the exclusive lock on the owner's folders, as a folder move
 * and a folder delete do, so its checks never miss one that has not committed yet.
 */
export async function createShare(
	input: NewShare,
	now = new Date()
): Promise<{ share: Share; granteeExists: boolean; notify: boolean }> {
	const email = normalizeEmail(input.email);
	// The account behind a team space receives nothing (decision 0027).
	if (isTeamOwnerEmail(email)) {
		throw new ShareError('address', 'Nothing can be shared with this address');
	}
	try {
		return await inOwnerFolders(input.ownerId, 'exclusive', (tx) =>
			createShareInTx(tx, input, email, now)
		);
	} catch (err) {
		if (uniqueViolation(err) === 'share_folder_email_idx') {
			throw new ShareError('exists', 'This folder is already shared with this person');
		}
		throw err;
	}
}

async function createShareInTx(
	tx: Tx,
	input: NewShare,
	email: string,
	now: Date
): Promise<{ share: Share; granteeExists: boolean; notify: boolean }> {
	const [owner] = await tx.select().from(user).where(eq(user.id, input.ownerId));
	if (!owner) throw new ShareError('not_found', 'Unknown owner');
	await assertNotSuspended(owner.id, tx);
	if (normalizeEmail(owner.email) === email)
		throw new ShareError('self', 'You cannot share with yourself');

	const [target] = await tx
		.select()
		.from(folder)
		.where(and(eq(folder.id, input.folderId), eq(folder.ownerId, input.ownerId)));
	if (!target) throw new ShareError('not_found', 'Unknown folder');
	const privateAbove = await tx
		.select({ path: folder.path })
		.from(folder)
		.where(and(eq(folder.ownerId, input.ownerId), eq(folder.isPrivate, true)));
	if (privateAbove.some((p) => isWithin(target.path, p.path))) {
		throw new ShareError('private', 'A private folder cannot be shared');
	}

	// No nested shares with the same person: one folder inside another would appear twice.
	// A declined share gives nothing, so only the same folder counts among those.
	const sameGrantee = await tx
		.select({ id: share.id, path: folder.path, status: share.status })
		.from(share)
		.innerJoin(folder, eq(folder.id, share.folderId))
		.where(and(eq(share.ownerId, input.ownerId), eq(share.granteeEmail, email)));
	const same = sameGrantee.find((s) => s.path === target.path);
	if (same && same.status !== 'declined') {
		throw new ShareError('exists', 'This folder is already shared with this person');
	}
	if (
		sameGrantee.some(
			(s) =>
				s.status !== 'declined' && (isWithin(target.path, s.path) || isWithin(s.path, target.path))
		)
	) {
		throw new ShareError(
			'overlap',
			'A folder above or below this one is already shared with this person'
		);
	}

	await assertCanShareFolder(input.ownerId, target.id, tx);
	const [grantee] = await tx
		.select()
		.from(user)
		.where(sql`lower(${user.email}) = ${email}`);
	const notify = !(await declinedRecently(target.id, email, now, tx));
	if (same) {
		// Shared again after a decline: the same share waits for an answer once more.
		const [row] = await tx
			.update(share)
			.set({
				access: input.access,
				status: 'pending',
				respondedAt: null,
				mountName: null,
				skillsAcceptedHash: null,
				...NO_PLACE,
				granteeId: grantee?.id ?? null,
				createdAt: now
			})
			.where(and(eq(share.id, same.id), eq(share.status, 'declined')))
			.returning();
		if (!row) throw new ShareError('exists', 'This folder is already shared with this person');
		await forgetNames(tx, same.id);
		return { share: row, granteeExists: Boolean(grantee), notify };
	}
	// A pending share has no mount name yet, so no name can clash.
	const [created] = await tx
		.insert(share)
		.values({
			folderId: target.id,
			ownerId: input.ownerId,
			granteeEmail: email,
			granteeId: grantee?.id ?? null,
			access: input.access,
			status: 'pending',
			createdAt: now
		})
		.returning();
	return { share: created, granteeExists: Boolean(grantee), notify };
}

/**
 * Gives a new account the shares that were made for its email before it existed. They stay
 * pending: creating the account is not a yes to any folder (decision 0050), so the person
 * accepts or declines each one under "Shared with me". Returns the owners, whose invitation
 * brought a new account.
 */
export async function attachPendingShares(userId: string, email: string): Promise<string[]> {
	const pending = await db
		.update(share)
		.set({ granteeId: userId })
		.where(and(eq(share.granteeEmail, normalizeEmail(email)), isNull(share.granteeId)))
		.returning({ ownerId: share.ownerId });
	return [...new Set(pending.map((p) => p.ownerId))];
}

/** What a share loses when it ends, with its earlier names (`forgetNames`): the place is of one share. */
const NO_PLACE = { parentFolderId: null, skillsMountName: null, renamePending: false };

async function forgetNames(tx: Tx, shareId: string): Promise<void> {
	await tx.delete(shareFormerName).where(eq(shareFormerName.shareId, shareId));
}

/**
 * The name a share gets with the name its folder has now: one that is free among the mounts of the
 * recipient. In `holder`, a folder of the recipient's own, it is free there too, and never the one
 * of the folder of their rules. `fits` says whether the path of the share is short enough there.
 */
export async function nameOfShare(
	tx: Tx,
	granteeId: string,
	shareId: string,
	holder: string | null
): Promise<{ name: string; fits: boolean }> {
	const [source] = await tx
		.select({ path: folder.path, ownerName: user.name, ownerEmail: user.email })
		.from(share)
		.innerJoin(folder, eq(folder.id, share.folderId))
		.innerJoin(user, eq(user.id, share.ownerId))
		.where(eq(share.id, shareId));
	const name = await freeMountName(
		granteeId,
		source.path.split('/').at(-1) ?? source.path,
		displayName(source.ownerName, source.ownerEmail),
		undefined,
		shareId,
		tx,
		holder === null
			? []
			: [...(await namesIn(tx, granteeId, holder, shareId)), mountKey(SKILLS_FOLDER)]
	);
	const path = siteMountPath({ mount: name, place: holder });
	return { name, fits: holder === null || charLength(path) <= MAX_PATH_LENGTH };
}

/**
 * The recipient accepts a pending share: it gets its mount name and appears in their
 * notebook, and for their assistants within each connection's folders. Its skills still
 * wait for their own acceptance. Returns its mount name and the path it has.
 *
 * An invitation has a place when the required step of a rollback made it from a placed share
 * (decision 0168). The share is there again, as a placement would let it: under the exclusive lock
 * on the recipient's folders, or at the default place when it cannot be there any more.
 */
export async function acceptShare(
	granteeId: string,
	shareId: string,
	now = new Date()
): Promise<{ mount: string; path: string }> {
	const [invitation] = await db
		.select({ in: share.parentFolderId })
		.from(share)
		.where(and(eq(share.id, shareId), eq(share.granteeId, granteeId)));
	const accept = async (tx: Tx) => {
		// Before the folder's name is read: a rename by the owner marks this row, so it is either read
		// here or it finds the share accepted (`owner-rename.ts`).
		const [held] = await tx
			.select({ in: share.parentFolderId })
			.from(share)
			.where(
				and(eq(share.id, shareId), eq(share.granteeId, granteeId), eq(share.status, 'pending'))
			)
			.for('update');
		if (!held) throw new ShareError('not_found', 'Unknown share');
		const [holder] = held.in
			? await tx
					.select({ path: folder.path })
					.from(folder)
					.where(and(eq(folder.id, held.in), eq(folder.ownerId, granteeId)))
			: [];
		let place = holder && !isInSkillsFolder(`${holder.path}/_.md`) ? holder.path : null;
		let named = await nameOfShare(tx, granteeId, shareId, place);
		if (!named.fits) {
			place = null;
			named = await nameOfShare(tx, granteeId, shareId, place);
		}
		const mount = named.name;
		await tx
			.update(share)
			.set({
				status: 'accepted',
				respondedAt: now,
				mountName: mount,
				parentFolderId: place === null ? null : held.in,
				renamePending: false
			})
			.where(eq(share.id, shareId));
		return { mount, path: siteMountPath({ mount, place }) };
	};
	// An invitation gets no place, so one that has none needs no lock.
	return retryOnMountClash(() =>
		invitation?.in ? inOwnerFolders(granteeId, 'exclusive', accept) : db.transaction(accept)
	);
}

/**
 * The recipient declines a pending share. The owner sees "declined"; the decline is
 * remembered for the folder and the address, so sharing it again within the quiet period
 * sends no email.
 */
export async function declineShare(
	granteeId: string,
	shareId: string,
	now = new Date()
): Promise<void> {
	await db.transaction(async (tx) => {
		const [row] = await tx
			.update(share)
			.set({
				status: 'declined',
				respondedAt: now,
				mountName: null,
				skillsAcceptedHash: null,
				...NO_PLACE
			})
			.where(
				and(eq(share.id, shareId), eq(share.granteeId, granteeId), eq(share.status, 'pending'))
			)
			.returning({ folderId: share.folderId, email: share.granteeEmail });
		if (!row) throw new ShareError('not_found', 'Unknown share');
		await forgetNames(tx, shareId);
		await tx
			.insert(shareDecline)
			.values({ folderId: row.folderId, granteeEmail: row.email, declinedAt: now })
			.onConflictDoUpdate({
				target: [shareDecline.folderId, shareDecline.granteeEmail],
				set: { declinedAt: now }
			});
	});
}

/** A share waiting for the recipient's answer, as "Shared with me" shows it. */
export interface PendingShare {
	id: string;
	/** The folder's own name, chosen by the owner. */
	folderName: string;
	ownerName: string;
	ownerEmail: string;
	access: 'read' | 'write';
	createdAt: Date;
}

export async function listPendingShares(granteeId: string): Promise<PendingShare[]> {
	const rows = await db
		.select({
			s: share,
			path: folder.path,
			isPrivate: folder.isPrivate,
			ownerName: user.name,
			ownerEmail: user.email
		})
		.from(share)
		.innerJoin(folder, eq(folder.id, share.folderId))
		.innerJoin(user, eq(user.id, share.ownerId))
		.where(and(eq(share.granteeId, granteeId), eq(share.status, 'pending')))
		.orderBy(asc(share.createdAt));
	return rows
		.filter((r) => !r.isPrivate)
		.map(({ s, path, ownerName, ownerEmail }) => ({
			id: s.id,
			folderName: path.split('/').at(-1) ?? path,
			ownerName: displayName(ownerName, ownerEmail),
			ownerEmail,
			access: s.access,
			createdAt: s.createdAt
		}));
}

/** How the owner sees a share: waiting for a sign-up, for an answer, accepted or declined. */
export type ShareState = 'signup' | 'pending' | 'accepted' | 'declined';

export function shareState(s: Pick<Share, 'granteeId' | 'status'>): ShareState {
	if (s.status === 'pending' && s.granteeId === null) return 'signup';
	return s.status;
}

export interface OwnShare {
	id: string;
	folderPath: string;
	email: string;
	access: 'read' | 'write';
	state: ShareState;
	createdAt: Date;
}

export async function listSharesByOwner(ownerId: string): Promise<OwnShare[]> {
	const rows = await db
		.select({ s: share, path: folder.path })
		.from(share)
		.innerJoin(folder, eq(folder.id, share.folderId))
		.where(eq(share.ownerId, ownerId))
		.orderBy(asc(folder.path), asc(share.granteeEmail));
	return rows.map(({ s, path }) => ({
		id: s.id,
		folderPath: path,
		email: s.granteeEmail,
		access: s.access,
		state: shareState(s),
		createdAt: s.createdAt
	}));
}

/** The recipient's own folder that holds a share. */
const parent = alias(folder, 'parent');

/** Joins `parent` to a share of `granteeId`. `placesOf` then says which of them hold their share. */
function parentOf(granteeId: string): SQL {
	return and(eq(parent.id, share.parentFolderId), eq(parent.ownerId, granteeId))!;
}

/** An earlier name of a share. */
interface FormerName {
	name: string;
	/** When the share stopped having it, in seconds. */
	at: number;
}

/** The earlier names of a share, for a query on shares. */
const formerNames = sql<FormerName[]>`(select coalesce(jsonb_agg(jsonb_build_object(
		'name', old.name,
		'at', extract(epoch from old.replaced_at)
	)), '[]'::jsonb)
	from ${shareFormerName} as old where old.share_id = ${share.id})`;

interface HeldName {
	mount: string | null;
	/** The path of `parent`. */
	place: string | null;
	former: FormerName[];
}

/**
 * The place each share has, and which of its earlier names a folder of the person's own has there.
 * No folder of one's own can be at the path of a placed share. A release before the places can make
 * one, after a rollback: the share then shows at the default place, so that it does not hide that
 * folder. One query reads the person's folders for all the shares: the owners choose how many
 * names there are, and the person pays for each read.
 */
async function placesOf<T extends HeldName>(
	granteeId: string,
	shares: T[],
	q: Q
): Promise<(Omit<T, 'former'> & { former: (FormerName & { taken: boolean })[] })[]> {
	const placed = shares.flatMap(({ mount, place, former }) =>
		mount && place !== null
			? [mount, ...former.map((f) => f.name)].map((name) => siteMountPath({ mount: name, place }))
			: []
	);
	const own = new Map<string, string[]>();
	if (placed.length > 0) {
		// `offset 0` makes each side one scan with its keys computed once, whatever the join.
		const rows = await q
			.select({ wanted: sql<string>`wanted.path`, path: sql<string>`own.path` })
			.from(
				sql`(select path, lower(path) as key from ${folder}
					where ${folder.ownerId} = ${granteeId} offset 0) as own`
			)
			.innerJoin(
				sql`(select path, lower(path) as key
					from jsonb_array_elements_text(${JSON.stringify(placed)}::jsonb) as names(path) offset 0) as wanted`,
				sql`own.key = wanted.key`
			);
		for (const r of rows) own.set(r.wanted, [...(own.get(r.wanted) ?? []), r.path]);
	}
	return shares.map((s) => {
		const at = (name: string, place: string) =>
			own.get(siteMountPath({ mount: name, place })) ?? [];
		const hides =
			s.mount && s.place !== null && at(s.mount, s.place).some((p) => p.startsWith(`${s.place}/`));
		const place = hides ? null : s.place;
		const former = s.former.map((f) => ({
			...f,
			taken: place !== null && at(f.name, place).length > 0
		}));
		return { ...s, place, former };
	});
}

/**
 * The earlier names that still lead to each of `shares`, by share id: those that no mount has now
 * and no folder of one's own took. A name that two of them had goes to the one that had it last.
 * `taken` are the names of other mounts.
 */
function oldNames(
	shares: {
		id: string;
		mount: string;
		place: string | null;
		former: (FormerName & { taken: boolean })[];
	}[],
	taken: string[] = []
): Map<string, OldName[]> {
	const keyOf = (name: string, place: string | null) =>
		siteMountPath({ mount: mountKey(name), place });
	const used = new Set(taken.map((name) => keyOf(name, null)));
	for (const { mount, place } of shares) {
		used.add(keyOf(mount, null));
		if (place !== null) used.add(keyOf(mount, place));
	}
	const found = new Map<string, OldName[]>(shares.map((s) => [s.id, []]));
	const latest = shares
		.flatMap((s) => s.former.map((f) => ({ ...f, id: s.id, place: s.place })))
		.sort((a, b) => b.at - a.at);
	for (const { id, name, place, taken } of latest) {
		for (const at of place === null || taken ? [null] : [null, place]) {
			const key = keyOf(name, at);
			if (used.has(key)) continue;
			used.add(key);
			found.get(id)!.push({ name, place: at });
		}
	}
	return found;
}

/** A share in one of the recipient's own folders, also one whose owner made its folder private. */
export interface PlacedShare {
	shareId: string;
	mount: string;
	place: string;
	parentFolderId: string;
	/**
	 * Each earlier name that still leads to it in that folder. Not `old`, so that `mountAt` reads only
	 * the path it has: the person can give a path with one of these names to something else.
	 */
	former: OldName[];
}

/** The shares placed in the folders of `granteeId`: their paths are taken in that notebook. */
export async function placedShares(granteeId: string, q: Q = db): Promise<PlacedShare[]> {
	const rows = await q
		.select({
			shareId: share.id,
			mount: share.mountName,
			place: parent.path,
			parentFolderId: parent.id,
			former: formerNames
		})
		.from(share)
		.innerJoin(parent, parentOf(granteeId))
		.where(and(eq(share.granteeId, granteeId), eq(share.status, 'accepted')));
	const placed = (await placesOf(granteeId, rows, q)).flatMap(({ mount, place, ...r }) =>
		mount && place !== null ? [{ ...r, id: r.shareId, mount, place }] : []
	);
	const old = oldNames(placed);
	return placed.map(({ shareId, mount, place, parentFolderId }) => ({
		shareId,
		mount,
		place,
		parentFolderId,
		former: old.get(shareId)!.filter((o) => o.place !== null)
	}));
}

/**
 * The names the folder `place` of a notebook holds, as `mountKey` gives them: its folders, its live
 * notes with and without `.md`, and the shares placed in it, except one, by their present name and by
 * each earlier one that leads to them there.
 */
export async function namesIn(
	q: Q,
	ownerId: string,
	place: string,
	exceptShareId: string
): Promise<Set<string>> {
	const inside = (path: typeof folder.path | typeof note.path) =>
		sql`starts_with(${path}, ${`${place}/`})`;
	const folders = await q
		.select({ path: folder.path })
		.from(folder)
		.where(and(eq(folder.ownerId, ownerId), inside(folder.path)));
	const notes = await q
		.select({ path: note.path })
		.from(note)
		.where(and(eq(note.ownerId, ownerId), isNull(note.deletedAt), inside(note.path)));
	const placed = (await placedShares(ownerId, q)).filter(
		(s) => s.shareId !== exceptShareId && s.place === place
	);
	const names = [...folders, ...notes]
		.map((r) => r.path.slice(place.length + 1))
		.filter((name) => !name.includes('/'));
	return new Set(
		[
			...names,
			...names.map((n) => n.replace(/\.md$/i, '')),
			...placed.flatMap((s) => [s.mount, ...s.former.map((o) => o.name)])
		].map(mountKey)
	);
}

/** Every folder shared with the user and accepted by them, whatever the caller's scope. */
export async function listMounts(granteeId: string, q: Q = db): Promise<Mount[]> {
	const found = await q
		.select({
			s: share,
			mount: share.mountName,
			path: folder.path,
			ownerName: user.name,
			ownerEmail: user.email,
			isPrivate: folder.isPrivate,
			place: parent.path,
			former: formerNames
		})
		.from(share)
		.innerJoin(folder, eq(folder.id, share.folderId))
		.innerJoin(user, eq(user.id, share.ownerId))
		.leftJoin(parent, parentOf(granteeId))
		// Pending and declined shares never reach the notebook, a connection or an assistant.
		.where(and(eq(share.granteeId, granteeId), eq(share.status, 'accepted')))
		.orderBy(asc(share.mountName));
	const rows = await placesOf(granteeId, found, q);
	const teams = await teamMounts(granteeId, q);
	// Also of the shares that are not shown: a path that names one of them opens no other.
	const old = oldNames(
		rows.flatMap(({ s, mount, place, former }) =>
			mount ? [{ id: s.id, mount, place, former }] : []
		),
		teams.map((t) => t.mount)
	);
	const shares: Mount[] = rows
		.filter((r) => !r.isPrivate && r.s.mountName)
		.map(({ s, path, ownerName, ownerEmail, place }) => ({
			shareId: s.id,
			mount: s.mountName!,
			place,
			ownerId: s.ownerId,
			ownerName: displayName(ownerName, ownerEmail),
			folderId: s.folderId,
			folderPath: path,
			access: s.access,
			skillsAcceptedHash: s.skillsAcceptedHash,
			skillsMount: s.skillsMountName ?? s.mountName!,
			old: old.get(s.id)!,
			kind: 'share' as const
		}));
	return [...teams, ...shares];
}

/** The space of the person's team. After a trial that ended without payment it is read-only. */
async function teamMounts(userId: string, q: Q): Promise<Mount[]> {
	const rows = await q
		.select({ t: team, m: teamMember, path: folder.path })
		.from(teamMember)
		.innerJoin(team, eq(team.id, teamMember.teamId))
		.innerJoin(folder, eq(folder.id, team.folderId))
		.where(eq(teamMember.userId, userId));
	return rows.map(({ t, m, path }) => ({
		shareId: t.id,
		mount: m.mountName,
		place: null,
		ownerId: t.ownerUserId,
		ownerName: t.name,
		folderId: t.folderId,
		folderPath: path,
		access: teamState(t) === 'ended' ? 'read' : 'write',
		skillsAcceptedHash: null,
		skillsMount: m.mountName,
		old: [],
		kind: 'team',
		teamRole: m.role
	}));
}

/**
 * The mounts a scope may use: all of them, or for a limited connection those it was given and
 * those placed in a folder it was given. A placed share follows the marks of the folders around
 * it, as a folder of one's own does: an agent sees none in a private folder, and only reads one in
 * a protected folder. A connection that does not see the folder that holds a share gets the share
 * without its place, and no path through that folder leads to it: an answer would tell that the
 * folder is there.
 */
export async function mountsForScope(scope: Scope, q: Q = db): Promise<Mount[]> {
	const userId = scope.actorId ?? scope.userId;
	const hidden = new Set(scope.hiddenFolderIds ?? []);
	const mounts = (await listMounts(userId, q)).filter((m) => !hidden.has(m.folderId));
	const marked =
		scope.agent && mounts.some((m) => m.place !== null) ? await markedFolders(userId, q) : [];
	const { folderPaths } = scope;
	const allowed = new Set(scope.sharedFolderIds ?? []);
	return mounts.flatMap((m) => {
		const { place } = m;
		const around = marked.filter((f) => place !== null && isWithin(place, f.path));
		if (around.some((f) => f.isPrivate)) return [];
		const seesPlace =
			folderPaths === null || (place !== null && folderPaths.some((p) => isWithin(place, p)));
		if (!seesPlace && !allowed.has(m.folderId)) return [];
		const seen = seesPlace
			? m
			: { ...m, place: null, old: m.old.filter((name) => name.place === null) };
		const inProtected = around.some((f) => f.isProtected);
		return [inProtected ? { ...seen, access: 'read' as const, inProtected } : seen];
	});
}

/**
 * Whether a scope has a mount it sees wherever the mount is placed. A limited connection that was
 * not given the mount itself has it only inside the folder that holds it.
 */
export function hasEverywhere(scope: Scope, m: Pick<Mount, 'folderId'>): boolean {
	return scope.folderPaths === null || Boolean(scope.sharedFolderIds?.includes(m.folderId));
}

/** The person's own folders that have a private or protected mark. */
function markedFolders(userId: string, q: Q) {
	return q
		.select({ path: folder.path, isPrivate: folder.isPrivate, isProtected: folder.isProtected })
		.from(folder)
		.where(and(eq(folder.ownerId, userId), or(folder.isPrivate, folder.isProtected)));
}

const insideOf = (m: Mount, ownerPath: string) =>
	ownerPath === m.folderPath ? '' : ownerPath.slice(m.folderPath.length + 1);

/** A path of a mount, `inside` it, as the caller of `scope` reads it: an assistant, or the site. */
const pathFor = (scope: Pick<Scope, 'agent'>, m: Mount, inside: string): string =>
	scope.agent ? fixedMountPath(m.mount, inside) : siteMountPath(m, inside);

/** A path of the owner's notebook as the caller reads it. `caller` is the scope outside the mount. */
export function mountPath(caller: Pick<Scope, 'agent'>, m: Mount, ownerPath: string): string {
	return pathFor(caller, m, insideOf(m, ownerPath));
}

/**
 * The path of a skill or a playbook in the fingerprint of its set. It stays the same wherever the
 * person places the mount, and when its owner renames the folder.
 */
export function fingerprintPath(m: Mount, ownerPath: string): string {
	return fixedMountPath(m.skillsMount, insideOf(m, ownerPath));
}

/**
 * The scope that acts inside a shared folder: the owner's notebook, limited to that
 * folder, with the recipient as actor. Private folders stay hidden and protected ones
 * read-only even for the recipient on the site.
 */
export function scopeInMount(caller: Scope, m: Mount): Scope {
	return {
		userId: m.ownerId,
		actorId: caller.actorId ?? caller.userId,
		connectionId: caller.connectionId,
		canWrite: caller.canWrite && m.access === 'write',
		folderPaths: [m.folderPath],
		pathBase: m.folderPath,
		// Only the owner changes a shared folder's skills and playbooks, only admins a team's.
		skillsLocked: m.kind === 'team' ? (m.teamRole === 'admin' ? undefined : 'team') : 'share',
		...(m.kind === 'team'
			? { teamSpace: caller.agent ? ('agent' as const) : ('site' as const) }
			: {}),
		through: { caller, mount: m },
		agent: true
	};
}

/**
 * Runs `fn` with the scope that acts inside a mount (`scopeInMount`). The workspace module and
 * the skills call the notes service in a mount only through here: a refusal then names each path
 * as the caller sees it. The notebook stamp (`notes/stamp.ts`) uses the scope directly, for its
 * own query: it refuses nothing and returns a hash.
 * A path that is not in the mount (a note named like its root, `<folder>.md`) is the mount.
 */
export async function actInMount<T>(
	caller: Scope,
	m: Mount,
	fn: (inside: Scope) => T | Promise<T>
): Promise<T> {
	try {
		return await fn(scopeInMount(caller, m));
	} catch (err) {
		if (err instanceof NoteError) {
			err.inMount = true;
			err.namePaths((path) =>
				mountPath(caller, m, isWithin(path, m.folderPath) ? path : m.folderPath)
			);
		}
		throw err;
	}
}

/** What a path in a mount that the caller does not have answers. `root` is the mount's path. */
export function noSharedFolder(root: string): NoteError {
	return new NoteError('not_found', () => `No shared folder "${root}"`);
}

/**
 * The mount that `path` leads to for a scope and the owner's path there, or null for a path of
 * the person's own notebook. The fixed form of a mount the scope does not have throws not_found,
 * as if the note did not exist. An earlier name leads to the mount too, except for the mount itself
 * in a folder of one's own (`isFreeOldPath`).
 * The owner's path is normalised here, the way the notes service stores it, so that every
 * check on it sees the path that will be written. `mounts` lists the scope's mounts: a page
 * that reads many notes lists them once.
 */
export async function resolveMount(
	scope: Scope,
	path: string,
	mounts: (scope: Scope) => Promise<Mount[]> = mountsForScope
): Promise<{ mount: Mount; ownerPath: string } | null> {
	if (!canBeMounted(path)) return null;
	const found = mountAt(await mounts(scope), path);
	if (!found || isFreeOldPath(found, path)) {
		if (isFixedMountPath(path)) throw noSharedFolder(fixedMountRoot(path));
		return null;
	}
	return { mount: found.mount, ownerPath: await ownerPathIn(scope, found) };
}

/**
 * The path that the caller reads for `path`, when it leads to a mount in any form or by an earlier
 * name, the mount itself included; any other path as it is.
 */
export async function currentPath(scope: Scope, path: string): Promise<string> {
	const at = canBeMounted(path) ? mountAt(await mountsForScope(scope), path) : null;
	return at ? pathFor(scope, at.mount, at.inside) : path;
}

/**
 * What a refusal calls `path`, as the caller wrote it: in a mount, the path that the caller reads.
 * It names a mount only for a path that `resolveMount` leads there.
 */
export async function namedPath(scope: Scope, path: string): Promise<string> {
	const at = canBeMounted(path) ? mountAt(await mountsForScope(scope), path) : null;
	return at && !isFreeOldPath(at, path) ? pathFor(scope, at.mount, at.inside) : path;
}

/** The normalised path in the owner's notebook of what `mountAt` found. */
export function ownerPathIn(
	scope: Scope,
	{ mount, inside }: { mount: Mount; inside: string }
): Promise<string> {
	return actInMount(scope, mount, () =>
		normalizeFolderPath(inside ? `${mount.folderPath}/${inside}` : mount.folderPath)
	);
}

/**
 * Whether a link target of a note in the person's own notebook names a mount: the fixed form, or
 * a path in one of `mounts`.
 */
export function namesMount(mounts: Mount[], target: string): boolean {
	if (isFixedMountPath(target)) return true;
	const at = mountAt(mounts, target, { anyCase: true });
	return at !== null && !isFreeOldPath(at, target);
}

/**
 * The placed share that has taken a path of one's own notebook: the path is the share's, is under
 * it, or is of a note with its name beside it.
 */
export function takenByShare(placed: PlacedShare[], path: string): PlacedShare | null {
	const bare = mountAt(placed, path.replace(/\.md$/i, ''));
	return (mountAt(placed, path) ?? (bare?.inside === '' ? bare : null))?.mount ?? null;
}

/**
 * A share that ends leaves no trace in the recipient's connections, so sharing the
 * folder again later never brings back access the recipient did not choose again.
 */
export async function forgetInConnections(
	folderId: string,
	granteeId: string | null
): Promise<void> {
	if (!granteeId) return;
	await db
		.delete(connectionFolder)
		.where(
			and(
				eq(connectionFolder.folderId, folderId),
				inArray(
					connectionFolder.connectionId,
					db.select({ id: connection.id }).from(connection).where(eq(connection.userId, granteeId))
				)
			)
		);
}

/**
 * When a person loses a shared folder or a team space, their favourites of its notes go too,
 * so sharing it again later starts with none. Reads hide them anyway (`favourites.ts`).
 */
export async function forgetFavouritesIn(
	folderId: string,
	granteeId: string | null
): Promise<void> {
	if (!granteeId) return;
	const [root] = await db
		.select({ ownerId: folder.ownerId, path: folder.path })
		.from(folder)
		.where(eq(folder.id, folderId));
	if (!root) return;
	await db.delete(favourite).where(
		and(
			eq(favourite.userId, granteeId),
			inArray(
				favourite.noteId,
				db
					.select({ id: note.id })
					.from(note)
					.where(
						and(eq(note.ownerId, root.ownerId), sql`starts_with(${note.path}, ${`${root.path}/`})`)
					)
			)
		)
	);
}

export async function revokeShare(ownerId: string, shareId: string): Promise<void> {
	const rows = await db
		.delete(share)
		.where(and(eq(share.id, shareId), eq(share.ownerId, ownerId)))
		.returning({ folderId: share.folderId, granteeId: share.granteeId });
	if (rows.length === 0) throw new ShareError('not_found', 'Unknown share');
	await forgetInConnections(rows[0].folderId, rows[0].granteeId);
	await forgetFavouritesIn(rows[0].folderId, rows[0].granteeId);
}

/** The recipient removes a shared folder from their notebook. */
export async function leaveShare(granteeId: string, shareId: string): Promise<void> {
	const rows = await db
		.delete(share)
		.where(and(eq(share.id, shareId), eq(share.granteeId, granteeId)))
		.returning({ folderId: share.folderId });
	if (rows.length === 0) throw new ShareError('not_found', 'Unknown share');
	await forgetInConnections(rows[0].folderId, granteeId);
	await forgetFavouritesIn(rows[0].folderId, granteeId);
}

/**
 * Fingerprint of a set of skills and playbooks: path and content of each, in path order.
 * Without playbooks it is the fingerprint of the skills alone.
 */
export function skillsFingerprint(
	skills: { path: string | null; name: string; description: string; body: string }[],
	playbooks: { path: string; content: string }[] = []
): string {
	const h = createHash('sha256');
	for (const s of [...skills].sort((a, b) => (a.path ?? '').localeCompare(b.path ?? ''))) {
		h.update(`${s.path}\0${s.name}\0${s.description}\0${s.body}\0`);
	}
	for (const p of [...playbooks].sort((a, b) => a.path.localeCompare(b.path))) {
		h.update(`playbook\0${p.path}\0${p.content}\0`);
	}
	return h.digest('hex');
}

export async function acceptShareSkills(
	granteeId: string,
	shareId: string,
	fingerprint: string
): Promise<void> {
	const rows = await db
		.update(share)
		.set({ skillsAcceptedHash: fingerprint })
		.where(and(eq(share.id, shareId), eq(share.granteeId, granteeId), eq(share.status, 'accepted')))
		.returning({ id: share.id });
	if (rows.length === 0) throw new ShareError('not_found', 'Unknown share');
}

/** How many people a person shares folders with, for plan limits. */
export async function countSharedFolders(ownerId: string): Promise<number> {
	const [row] = await db
		.select({ n: sql<number>`count(distinct ${share.folderId})`.mapWith(Number) })
		.from(share)
		.where(eq(share.ownerId, ownerId));
	return row?.n ?? 0;
}
