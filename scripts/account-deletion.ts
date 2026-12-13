// Deleting one account and everything in it, for an operator answering a deletion request
// (the hosted service's privacy policy). Plain SQL on postgres.js and erasable TypeScript only,
// so Node runs it inside the image like scripts/send-issue.ts. scripts/delete-account.ts is
// the command; wiki/operations/hosted-service.md describes the procedure.
import { createHash } from 'node:crypto';
import type postgres from 'postgres';
import { parseAllowList } from './allow-list.ts';
import { OWNER_FOLDERS_LOCK_ID, ownerFoldersKey } from './folder-lock-key.ts';

type Sql = postgres.Sql | postgres.TransactionSql;

/** The id prefix of a team space's own account (TEAM_OWNER_ID_PREFIX in src/lib/server/teams/state.ts). */
export const TEAM_ACCOUNT_PREFIX = 'team_';

/** What goes with the account, counted before anything is deleted. */
export const DELETED = {
	notes: 'notes',
	notesInBin: 'notes in the recycle bin',
	versions: 'versions of those notes',
	folders: 'folders',
	sharesMade: 'folder shares made (pending or declined)',
	sharedFolders: 'folders other people accepted (they go for them too, with what they wrote there)',
	sharedPeople: 'people who accepted those folders (no email is sent)',
	othersFolderChoices: "folders chosen for other people's connections and tokens among those",
	sharesReceived: 'folder shares received or addressed to the email',
	declines: 'declines remembered for the email',
	favourites: 'favourites',
	notebookPreference: 'notebook preferences (the order of the sidebar)',
	connections: 'connections and API tokens',
	usageDays: 'days of connection activity',
	oauthClients: 'manual OAuth clients',
	othersConnections: "other people's connections through those clients (revoked)",
	oauthTokens: 'OAuth access and refresh tokens',
	oauthConsents: 'OAuth consents',
	sessions: 'sessions',
	passkeys: 'passkeys',
	signInMethods: 'sign-in methods (magic link, provider)',
	emailLog: 'lifecycle emails sent',
	emailPreference: 'email preferences',
	milestones: 'onboarding milestones',
	plan: 'plan',
	subscription: 'simulated subscription',
	billingProfile: 'billing profile',
	inviteRedemptions: 'invitation records (invited by or inviting)',
	teamMembership: 'team membership',
	teamInvitations: 'team invitations to the email',
	teamTrial: 'team trial record',
	soloTeam: 'team where the account is the only member, with its space',
	soloTeamNotes: "notes in that team's space (the recycle bin included)",
	soloTeamInvitations: 'invitations to that team',
	soloTeamSubscription: "that team's simulated subscription",
	suspension: 'suspension',
	signInLinks: 'pending sign-in links and codes',
	requestCounters: 'request counters with the email, the account id or a connection id in the key',
	allowList: 'the email in the sign-up allow list saved in the Admin tab (logged as a change)',
	setupAdminEmail: "the setup wizard's admin address"
} as const;

/** What stays, and why it is shown: it still names or came from the person. */
export const KEPT = {
	teamEvents: 'team audit log rows that name the person (decision 0028 keeps them)',
	teamsLeft: 'teams the account leaves, each with a "member_left" row "account deleted" in its log',
	versionsInOthersNotes: "versions the person wrote in other people's notes (author removed)",
	adminActions: 'admin log rows about the account (kept without its id, as "a deleted account")',
	deletionHash: 'a one-way hash of the account id, for 30 days, to delete it again after a restore'
} as const;

/** Who deletes, for the admin log rows the deletion writes: an admin, the person or this script. */
export type DeletionActor =
	{ actorId: string; by?: never } | { actorId: null; by: 'owner' | 'script' };

export type RefusalCode = 'team_space' | 'instance_admin' | 'last_admin';

/** The detail of the "member_left" row a deletion writes in the log of each team it leaves. */
export const LEFT_BY_DELETION = { reason: 'account deleted' } as const;

export interface Refusal {
	code: RefusalCode;
	message: string;
}

export interface AccountDeletionPlan {
	account: { id: string; email: string; createdAt: Date };
	deletes: Record<keyof typeof DELETED, number>;
	keeps: Record<keyof typeof KEPT, number>;
	/** Cases that need a decision: while there is one, nothing is deleted. */
	refusals: Refusal[];
	/**
	 * Running Stripe subscriptions that go with the account: its own, and that of a team where
	 * it is the only member. The caller cancels them in Stripe after the deletion.
	 */
	stripeSubscriptions: string[];
}

export class AccountDeletionError extends Error {
	readonly code: 'not_found' | 'ambiguous' | 'refused';
	readonly plan: AccountDeletionPlan | null;

	constructor(
		code: 'not_found' | 'ambiguous' | 'refused',
		message: string,
		plan: AccountDeletionPlan | null = null
	) {
		super(message);
		this.name = 'AccountDeletionError';
		this.code = code;
		this.plan = plan;
	}
}

function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}

/**
 * The `rate_limit` rows to delete, as a condition. The limiter lowercases every subject
 * (`enforce` in src/lib/server/rate-limit/limiter.ts) and builds keys as `<limit>:<subject>`,
 * where a subject can be a pair (`share_pair:<owner id>:<email>`). A key matches when any of
 * its `:`-separated parts after the limit's name is the email, the account id or the id of one
 * of its connections, compared in lower case. Only a whole part matches, so another person's
 * key that merely contains the email or the id stays.
 */
function counterKeyIsTheirs(sql: Sql, id: string, em: string) {
	return sql`(string_to_array(lower(rate_limit.key), ':'))[2:] && (
		array[${em}::text, ${id.toLowerCase()}::text]
		|| array(select lower(c.id::text) from connection c where c.user_id = ${id}))`;
}

/**
 * The `verification` rows of the email, as a condition: a sign-in link holds it in its JSON
 * value (Better Auth's magic-link plugin), a sign-in code in its identifier (the email OTP
 * plugin, `codeIdentifier` in src/lib/server/sign-in/code.ts).
 */
function signInRowIsTheirs(sql: Sql, em: string) {
	return sql`(position(${`"${em}"`} in lower(verification.value)) > 0
		or verification.identifier = ${`sign-in-otp-${em}`})`;
}

async function findAccount(
	sql: Sql,
	email: string,
	lock: boolean
): Promise<AccountDeletionPlan['account']> {
	const rows = lock
		? await sql<AccountDeletionPlan['account'][]>`
				select id, email, created_at as "createdAt" from "user"
				where lower(email) = ${normalizeEmail(email)} for update`
		: await sql<AccountDeletionPlan['account'][]>`
				select id, email, created_at as "createdAt" from "user"
				where lower(email) = ${normalizeEmail(email)}`;
	if (rows.length === 0) throw new AccountDeletionError('not_found', `No account has ${email}.`);
	if (rows.length > 1) {
		throw new AccountDeletionError(
			'ambiguous',
			`${rows.length} accounts match ${email} when case is ignored; delete by hand.`
		);
	}
	return rows[0];
}

/** The account, or its team, is not one whose folders the deletion locked: it starts again. */
class FoldersNotLocked extends Error {
	constructor() {
		super('The team of the account changed during the deletion. Nothing was deleted. Try again.');
		this.name = 'FoldersNotLocked';
	}
}

/** How many times a deletion starts when the team of the account changes meanwhile. */
const DELETION_ATTEMPTS = 3;

/**
 * Takes the exclusive lock on the folders of the accounts and of their teams' spaces (decision
 * 0156), and returns the owners of those folders. A change that holds the lock can wait for the
 * account's row, because its records refer to the person, while the deletion waits for a folder
 * or the team that the change holds. Every deletion takes the locks in one order, so none waits
 * for another in a circle: the accounts' own folders, then the spaces, each by the lock's key.
 * A space is last, so its team does not wait while the deletion waits for the person's folders.
 */
async function lockFolders(
	tx: postgres.TransactionSql,
	accountIds: string[]
): Promise<ReadonlySet<string>> {
	const lockAll = async (ownerIds: string[]) => {
		for (const key of ownerIds.map(ownerFoldersKey).sort((a, b) => a - b)) {
			await tx`select pg_advisory_xact_lock(${OWNER_FOLDERS_LOCK_ID}::int, ${key}::int)`;
		}
	};
	await lockAll(accountIds);
	const spaces = await tx<{ ownerId: string }[]>`
		select distinct t.owner_user_id as "ownerId"
		from team_member m join team t on t.id = m.team_id where m.user_id = any(${accountIds})`;
	const spaceIds = spaces.map((s) => s.ownerId);
	await lockAll(spaceIds);
	return new Set([...accountIds, ...spaceIds]);
}

/**
 * Runs `run` in a transaction that holds the folders of the accounts `find` returns
 * (`lockFolders`) before any row lock. It starts again when `run` needs the folders of another
 * owner: to wait for them with row locks held could make a circle.
 */
async function withFolders<T>(
	sql: postgres.Sql,
	find: (tx: postgres.TransactionSql) => Promise<string[]>,
	run: (tx: postgres.TransactionSql, locked: ReadonlySet<string>) => Promise<T>
): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await sql.begin(async (tx) => run(tx, await lockFolders(tx, await find(tx))));
		} catch (err) {
			if (!(err instanceof FoldersNotLocked) || attempt === DELETION_ATTEMPTS) throw err;
		}
	}
}

/** The team the account is the only member of, which goes with it; null when there is none. */
interface SoloTeam {
	teamId: string;
	/** The team space's own account, whose deletion takes the team and its space. */
	ownerId: string;
}

async function soloTeamOf(sql: Sql, id: string): Promise<SoloTeam | null> {
	const [row] = await sql<SoloTeam[]>`
		select t.id as "teamId", t.owner_user_id as "ownerId"
		from team_member m join team t on t.id = m.team_id
		where m.user_id = ${id}
			and (select count(*) from team_member a where a.team_id = t.id) = 1`;
	return row ?? null;
}

/** The running Stripe subscriptions of the account and of its team of one (decision 0129). */
async function stripeSubscriptionsOf(sql: Sql, id: string): Promise<string[]> {
	const solo = await soloTeamOf(sql, id);
	const rows = await sql<{ id: string }[]>`
		select stripe_subscription_id as id from subscription
		where stripe_subscription_id is not null and status <> 'ended'
			and user_id in (${id}, ${solo?.ownerId ?? id})
		order by stripe_subscription_id`;
	return rows.map((r) => r.id);
}

/** The account's folders that other people accepted, and how many people accepted them. */
export async function sharedFoldersOf(
	sql: Sql,
	id: string
): Promise<{ folders: number; people: number }> {
	const [row] = await sql<{ folders: number; people: number }[]>`
		select count(distinct folder_id)::int as folders,
			count(distinct coalesce(grantee_id, lower(grantee_email)))::int as people
		from share where owner_id = ${id} and status = 'accepted'`;
	return row;
}

/** One line for an operator about the accepted folders that go with the account, or null. */
export function sharedFoldersLine({ folders, people }: { folders: number; people: number }) {
	if (folders === 0) return null;
	return `Deleting it also deletes ${folders} folder${folders === 1 ? '' : 's'} that ${people} other ${people === 1 ? 'person' : 'people'} accepted, with what they wrote there.`;
}

async function countsFor(
	sql: Sql,
	id: string,
	email: string
): Promise<Pick<AccountDeletionPlan, 'deletes' | 'keeps'>> {
	const em = normalizeEmail(email);
	const solo = await soloTeamOf(sql, id);
	const soloTeamId = solo?.teamId ?? null;
	const soloOwnerId = solo?.ownerId ?? null;
	const shared = await sharedFoldersOf(sql, id);
	type Counted = Exclude<
		keyof typeof DELETED,
		'allowList' | 'sharedFolders' | 'sharedPeople' | 'soloTeam'
	>;
	const [row] = await sql<Record<Counted | keyof typeof KEPT, number>[]>`
		select
			(select count(*) from note where owner_id = ${id} and deleted_at is null)::int as "notes",
			(select count(*) from note where owner_id = ${id} and deleted_at is not null)::int as "notesInBin",
			(select count(*) from note_version v join note n on n.id = v.note_id
				where n.owner_id = ${id})::int as "versions",
			(select count(*) from folder where owner_id = ${id})::int as "folders",
			(select count(*) from share where owner_id = ${id} and status <> 'accepted')::int as "sharesMade",
			(select count(*) from connection_folder cf
				join connection c on c.id = cf.connection_id
				join folder f on f.id = cf.folder_id
				where f.owner_id = ${id} and c.user_id <> ${id})::int as "othersFolderChoices",
			(select count(*) from share where owner_id <> ${id}
				and (grantee_id = ${id} or lower(grantee_email) = ${em}))::int as "sharesReceived",
			(select count(*) from share_decline where lower(grantee_email) = ${em})::int as "declines",
			(select count(*) from favourite where user_id = ${id})::int as "favourites",
			(select count(*) from notebook_preference where user_id = ${id})::int as "notebookPreference",
			(select count(*) from connection where user_id = ${id})::int as "connections",
			(select count(*) from connection_usage u join connection c on c.id = u.connection_id
				where c.user_id = ${id})::int as "usageDays",
			(select count(*) from oauth_client where user_id = ${id})::int as "oauthClients",
			(select count(*) from connection c
				where c.client_id in (select client_id from oauth_client where user_id = ${id})
				and c.user_id <> ${id} and c.kind = 'oauth' and c.status <> 'revoked')::int as "othersConnections",
			((select count(*) from oauth_access_token where user_id = ${id})
				+ (select count(*) from oauth_refresh_token where user_id = ${id}))::int as "oauthTokens",
			(select count(*) from oauth_consent where user_id = ${id})::int as "oauthConsents",
			(select count(*) from session where user_id = ${id})::int as "sessions",
			(select count(*) from passkey where user_id = ${id})::int as "passkeys",
			(select count(*) from account where user_id = ${id})::int as "signInMethods",
			(select count(*) from email_log where user_id = ${id})::int as "emailLog",
			(select count(*) from email_preference where user_id = ${id})::int as "emailPreference",
			(select count(*) from user_milestone where user_id = ${id})::int as "milestones",
			(select count(*) from user_plan where user_id = ${id})::int as "plan",
			(select count(*) from subscription where user_id = ${id})::int as "subscription",
			(select count(*) from billing_profile where user_id = ${id})::int as "billingProfile",
			(select count(*) from invite_redemption
				where new_user_id = ${id} or inviter_id = ${id})::int as "inviteRedemptions",
			(select count(*) from team_member where user_id = ${id})::int as "teamMembership",
			(select count(*) from team_invitation where lower(email) = ${em})::int as "teamInvitations",
			(select count(*) from team_trial where user_id = ${id})::int as "teamTrial",
			(select count(*) from note where owner_id = ${soloOwnerId})::int as "soloTeamNotes",
			(select count(*) from team_invitation where team_id = ${soloTeamId})::int as "soloTeamInvitations",
			(select count(*) from subscription where user_id = ${soloOwnerId})::int as "soloTeamSubscription",
			(select count(*) from user_suspension where user_id = ${id})::int as "suspension",
			(select count(*) from verification
				where ${signInRowIsTheirs(sql, em)})::int as "signInLinks",
			(select count(*) from rate_limit where ${counterKeyIsTheirs(sql, id, em)})::int as "requestCounters",
			(select count(*) from instance where lower(admin_email) = ${em})::int as "setupAdminEmail",
			(select count(*) from team_event where team_id is distinct from ${soloTeamId}
				and (actor_id = ${id} or lower(subject) = ${em}
					or position(${`<${em}>`} in lower(actor_label)) > 0))::int as "teamEvents",
			(select count(*) from team_member where user_id = ${id}
				and team_id is distinct from ${soloTeamId})::int as "teamsLeft",
			(select count(*) from note_version v join note n on n.id = v.note_id
				where v.actor_user_id = ${id} and n.owner_id <> ${id}
					and n.owner_id is distinct from ${soloOwnerId})::int as "versionsInOthersNotes",
			(select count(*) from admin_action where target_user_id = ${id})::int as "adminActions",
			1 as "deletionHash"`;
	const counts = {
		...row,
		sharedFolders: shared.folders,
		sharedPeople: shared.people,
		soloTeam: solo ? 1 : 0,
		allowList: (await savedAllowList(sql, em))?.has ? 1 : 0
	};
	const deletes = {} as AccountDeletionPlan['deletes'];
	for (const key of Object.keys(DELETED) as (keyof typeof DELETED)[]) deletes[key] = counts[key];
	const keeps = {} as AccountDeletionPlan['keeps'];
	for (const key of Object.keys(KEPT) as (keyof typeof KEPT)[]) keeps[key] = counts[key];
	return { deletes, keeps };
}

/**
 * The sign-up allow list the Admin tab saved, and whether the email is one of its entries;
 * null while the tab never saved it (SIGNUP_ALLOW gives it then, and stays as configured).
 * `saveSignupSettings` in src/lib/server/instance/signups.ts writes it.
 */
async function savedAllowList(
	sql: Sql,
	em: string,
	lock = false
): Promise<{ mode: string; entries: string[]; has: boolean } | null> {
	const [row] = lock
		? await sql<{ signups: string | null; allow: string | null }[]>`
				select signups, signup_allow as allow from instance where id = 1 for update`
		: await sql<{ signups: string | null; allow: string | null }[]>`
				select signups, signup_allow as allow from instance where id = 1`;
	if (!row || row.signups === null) return null;
	const entries = [...new Set(parseAllowList(row.allow))];
	return { mode: row.signups, entries, has: entries.includes(em) };
}

/**
 * Takes the email out of the saved allow list, with the admin log row any change to the list
 * writes (counts only), and clears the setup wizard's address when it is this one.
 */
async function forgetInInstance(
	tx: postgres.TransactionSql,
	em: string,
	actor: DeletionActor
): Promise<void> {
	await tx`update instance set admin_email = null, updated_at = now() where lower(admin_email) = ${em}`;
	const list = await savedAllowList(tx, em, true);
	if (!list?.has) return;
	const rest = list.entries.filter((entry) => entry !== em);
	await tx`update instance set signup_allow = ${rest.join(', ')}, updated_at = now() where id = 1`;
	const details = {
		mode: list.mode,
		modeChanged: false,
		added: 0,
		removed: 1,
		total: rest.length,
		...(actor.by ? { by: actor.by } : {})
	};
	await tx`insert into admin_action (actor_id, action, details)
		values (${actor.actorId}, 'signups_changed', ${JSON.stringify(details)}::jsonb)`;
}

async function refusalsFor(sql: Sql, id: string): Promise<Refusal[]> {
	if (id.startsWith(TEAM_ACCOUNT_PREFIX)) {
		return [
			{
				code: 'team_space',
				message:
					"This is a team space's own account. It goes only with its team, which this script does not delete."
			}
		];
	}
	const refusals: Refusal[] = [];
	const [admin] = await sql`select 1 from admin where user_id = ${id}`;
	if (admin) {
		refusals.push({
			code: 'instance_admin',
			message:
				'This account is an admin of the installation. Remove it from the admins in the Admin tab first.'
		});
	}
	// A team of one goes with the account; with other members it keeps an admin.
	const lastAdmin = await sql<{ name: string; others: number }[]>`
		select t.name, (select count(*) from team_member a where a.team_id = t.id)::int - 1 as others
		from team_member m join team t on t.id = m.team_id
		where m.user_id = ${id} and m.role = 'admin'
			and (select count(*) from team_member a where a.team_id = t.id and a.role = 'admin') <= 1
			and (select count(*) from team_member a where a.team_id = t.id) > 1`;
	for (const t of lastAdmin) {
		refusals.push({
			code: 'last_admin',
			message: `The account is the only admin of the team "${t.name}", which has ${t.others} other member${t.others === 1 ? '' : 's'}. Make one of them an admin first.`
		});
	}
	return refusals;
}

/** What deleting the account of `email` would delete, keep and refuse. Changes nothing. */
export async function planAccountDeletion(sql: Sql, email: string): Promise<AccountDeletionPlan> {
	const account = await findAccount(sql, email, false);
	const counts = await countsFor(sql, account.id, account.email);
	return {
		account,
		...counts,
		refusals: await refusalsFor(sql, account.id),
		stripeSubscriptions: await stripeSubscriptionsOf(sql, account.id)
	};
}

/**
 * Deletes the account of `email` and everything in it, in one transaction, or throws and
 * changes nothing. The folders (`lockFolders`), the account's row, its team and its shares are
 * locked first, so nobody changes the team's members or roles, or accepts a share, between the
 * checks and the delete. `record` runs in the same transaction after the delete (the Admin tab
 * writes its log row there). `actor` is who the admin log names for the allow-list change; this script by default.
 * Every admin log row about the account, `record`'s included, then loses the account's id.
 */
export async function deleteAccount(
	sql: postgres.Sql,
	email: string,
	opts: {
		record?: (tx: postgres.TransactionSql, plan: AccountDeletionPlan) => Promise<unknown>;
		actor?: DeletionActor;
	} = {}
): Promise<AccountDeletionPlan> {
	return withFolders(
		sql,
		async (tx) => [(await findAccount(tx, email, false)).id],
		(tx, locked) => deleteInTransaction(tx, locked, email, opts)
	);
}

async function deleteInTransaction(
	tx: postgres.TransactionSql,
	locked: ReadonlySet<string>,
	email: string,
	opts: {
		record?: (tx: postgres.TransactionSql, plan: AccountDeletionPlan) => Promise<unknown>;
		actor?: DeletionActor;
	}
): Promise<AccountDeletionPlan> {
	const actor: DeletionActor = opts.actor ?? { actorId: null, by: 'script' };
	const account = await findAccount(tx, email, true);
	const id = account.id;
	const em = normalizeEmail(account.email);
	// With its row locked, the account can join or make no team until the end.
	const [member] = await tx<{ teamId: string; ownerId: string }[]>`
		select t.id as "teamId", t.owner_user_id as "ownerId"
		from team_member m join team t on t.id = m.team_id where m.user_id = ${id}`;
	if (!locked.has(id) || (member && !locked.has(member.ownerId))) throw new FoldersNotLocked();
	if (member) await tx`select id from team where id = ${member.teamId} for update`;
	await tx`select id from share where owner_id = ${id} for update`;
	const plan: AccountDeletionPlan = {
		account,
		...(await countsFor(tx, id, account.email)),
		refusals: await refusalsFor(tx, id),
		stripeSubscriptions: await stripeSubscriptionsOf(tx, id)
	};
	if (plan.refusals.length > 0) {
		throw new AccountDeletionError('refused', 'The account needs a decision first.', plan);
	}
	// Deleting a manual client revokes every connection made through it (decision 0056).
	await tx`
		update connection set status = 'revoked', revoked_at = now(), pending_session_id = null,
			updated_at = now()
		where client_id in (select client_id from oauth_client where user_id = ${id})
			and user_id <> ${id} and kind = 'oauth' and status <> 'revoked'`;
	// Rows that hold the email without a reference to the account.
	await tx`delete from share where owner_id <> ${id} and lower(grantee_email) = ${em}`;
	await tx`delete from share_decline where lower(grantee_email) = ${em}`;
	await tx`delete from team_invitation where lower(email) = ${em}`;
	await tx`delete from verification where ${signInRowIsTheirs(tx, em)}`;
	await tx`delete from rate_limit where ${counterKeyIsTheirs(tx, id, em)}`;
	// A team of one goes with its space's own account: the space, its notes, its invitations,
	// its audit log and its subscription and billing all reference that account.
	const solo = await soloTeamOf(tx, id);
	if (solo) await tx`delete from "user" where id = ${solo.ownerId}`;
	// Every other team logs that the person left, with the name and email copied in, at the time
	// of the clock as every event (`recordTeamEvent`): after the changes the deletion waited for.
	const [person] = await tx<{ name: string | null }[]>`select name from "user" where id = ${id}`;
	const label = person.name?.trim() ? `${person.name.trim()} <${account.email}>` : account.email;
	await tx`
		insert into team_event (team_id, at, kind, actor_id, actor_label, subject, details)
		select team_id, clock_timestamp(), 'member_left', ${id}, ${label}, ${account.email},
			${JSON.stringify(LEFT_BY_DELETION)}::jsonb
		from team_member where user_id = ${id}`;
	// Everything else references the account and goes with it (on delete cascade): the
	// folders others accepted take their shares, the notes written there and the folder
	// choices of their connections. Versions in other people's notes and the team audit log
	// keep their rows without the reference.
	await tx`delete from "user" where id = ${id}`;
	await forgetInInstance(tx, em, actor);
	if (opts.record) await opts.record(tx, plan);
	// The admin log keeps what was done, for "a deleted account" without its id.
	await tx`
		update admin_action
		set target_user_id = null, details = details || '{"deletedAccount":true}'::jsonb
		where target_user_id = ${id}`;
	await tx`
		insert into deleted_account (id_hash) values (${deletedAccountHash(id)})
		on conflict (id_hash) do update set deleted_at = now()`;
	return plan;
}

/**
 * The fixed label of the one-way hash of a deleted account's id. It keeps the hash apart from
 * any other digest of the id, and from the analytics id, which is an HMAC keyed from
 * BETTER_AUTH_SECRET (`analyticsId` in src/lib/server/posthog.ts).
 */
export const DELETED_ACCOUNT_LABEL = 'caderno deleted account v1:';

/** SHA-256 of the label and the account's id, in hex. Account ids are random, so it cannot be guessed back. */
export function deletedAccountHash(id: string): string {
	return createHash('sha256').update(`${DELETED_ACCOUNT_LABEL}${id}`, 'utf8').digest('hex');
}

/**
 * The accounts whose id hash is in `deleted_account`: deleted after the backup a restore
 * brought back. The same hash in SQL, so no id leaves the database to be compared.
 */
async function restoredAccounts(sql: Sql): Promise<{ id: string; email: string }[]> {
	return sql<{ id: string; email: string }[]>`
		select id, email from "user"
		where encode(sha256(convert_to(${DELETED_ACCOUNT_LABEL} || id, 'UTF8')), 'hex')
			in (select id_hash from deleted_account)
		order by email`;
}

/** What re-deleting the restored accounts would delete, keep and refuse. Changes nothing. */
export async function planRedeletion(sql: Sql): Promise<AccountDeletionPlan[]> {
	const plans: AccountDeletionPlan[] = [];
	for (const { email } of await restoredAccounts(sql)) {
		plans.push(await planAccountDeletion(sql, email));
	}
	return plans;
}

/**
 * Deletes again, in one transaction, every account a backup restore brought back after it was
 * deleted, with the same deletion and refusals: one refusal and nothing changes.
 */
export async function redeleteFromHashes(sql: postgres.Sql): Promise<AccountDeletionPlan[]> {
	return withFolders(
		sql,
		async (tx) => (await restoredAccounts(tx)).map((a) => a.id),
		async (tx, locked) => {
			const plans: AccountDeletionPlan[] = [];
			for (const { email } of await restoredAccounts(tx)) {
				plans.push(await deleteInTransaction(tx, locked, email, {}));
			}
			return plans;
		}
	);
}

/** The plan as lines for the terminal. */
export function formatPlan(plan: AccountDeletionPlan): string {
	const lines = [
		`Account ${plan.account.id} <${plan.account.email}>, created ${plan.account.createdAt.toISOString()}`,
		'Deleted with it:'
	];
	for (const [key, label] of Object.entries(DELETED)) {
		const n = plan.deletes[key as keyof typeof DELETED];
		if (n > 0) lines.push(`  ${String(n).padStart(6)}  ${label}`);
	}
	lines.push('Kept:');
	for (const [key, label] of Object.entries(KEPT)) {
		lines.push(`  ${String(plan.keeps[key as keyof typeof KEPT]).padStart(6)}  ${label}`);
	}
	if (plan.stripeSubscriptions.length > 0) {
		lines.push('Stripe subscriptions cancelled after the deletion:');
		for (const id of plan.stripeSubscriptions) lines.push(`  - ${id}`);
	}
	if (plan.refusals.length > 0) {
		lines.push('Refused, needs a decision first:');
		for (const r of plan.refusals) lines.push(`  - [${r.code}] ${r.message}`);
	}
	return lines.join('\n');
}
