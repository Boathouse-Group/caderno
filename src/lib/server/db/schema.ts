import { sql } from 'drizzle-orm';
import {
	bigint,
	boolean,
	check,
	customType,
	date,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import type { PageMeta } from '#lib/markdown/page-meta.ts';
import { user } from './auth.schema';

const tsvector = customType<{ data: string }>({
	dataType: () => 'tsvector'
});

const timestamps = {
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
};

/**
 * Folder paths have no leading or trailing slash ("Projects/Work").
 * A folder exists explicitly so it can be empty and carry flags.
 */
export const folder = pgTable(
	'folder',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		ownerId: text('owner_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		path: text('path').notNull(),
		/** Visible on the site, invisible to every agent. Applies to sub-folders. */
		isPrivate: boolean('is_private').notNull().default(false),
		/** Agents can read but not write. Applies to sub-folders. */
		isProtected: boolean('is_protected').notNull().default(false),
		...timestamps
	},
	(t) => [uniqueIndex('folder_owner_path_idx').on(t.ownerId, t.path)]
);

/** Note paths include the `.md` extension ("Projects/Work/Plan.md"). */
export const note = pgTable(
	'note',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		ownerId: text('owner_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		path: text('path').notNull(),
		content: text('content').notNull(),
		frontmatter: jsonb('frontmatter').$type<Record<string, unknown>>().notNull().default({}),
		tags: text('tags')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		/** Wikilink targets as written, without alias or heading. */
		links: text('links')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		/**
		 * The parse of the stored text was cut, or not run yet (decision 0138): `frontmatter`,
		 * `tags` and `links` are the last ones parsed, or empty, until the background job parses
		 * the note again.
		 */
		metaPending: boolean('meta_pending').notNull().default(false),
		/**
		 * How many times the background job's parse of this text was cut: of a pending note, or
		 * of a note it parses for its plain text or page metadata (`fillStoredValues`).
		 */
		metaAttempts: integer('meta_attempts').notNull().default(0),
		/** When the background job tries a pending note again; null for at once. */
		metaRetryAt: timestamp('meta_retry_at', { withTimezone: true }),
		/**
		 * The text as a person reads it (`plainText`), from the same parse as `frontmatter`, for
		 * search excerpts (decision 0148). Null while the note is pending, and for a note stored
		 * before the column, until the background job parses it.
		 */
		plainText: text('plain_text'),
		/**
		 * What the note page shows beside the text (title, description, properties, link and
		 * embed targets), from the same parse as `frontmatter` (decision 0146). Null for a note
		 * parsed before the column existed, until the background job parses it again.
		 */
		pageMeta: jsonb('page_meta').$type<PageMeta>(),
		/** Agents can read but not write. */
		isProtected: boolean('is_protected').notNull().default(false),
		/** Came from a starter vault: never counts toward the note limit. */
		isTemplate: boolean('is_template').notNull().default(false),
		/** Came from the Demo folder of a new account (also `isTemplate`): not the person's own for onboarding. */
		isDemo: boolean('is_demo').notNull().default(false),
		version: integer('version').notNull().default(1),
		/**
		 * `to_tsvector('simple', searchText(path || ' ' || content))`, set by the trigger
		 * `note_search_set` (migration 0023) on every insert and on every update that sets `path`,
		 * `content` or `search`, whatever value the write gives it.
		 */
		search: tsvector('search'),
		/**
		 * `to_tsvector('simple', searchText(' ' || content))`, the words of the text without the
		 * path, for a search in a mount (decision 0154, `mountWords`). Set by the trigger
		 * `note_text_words_set` (migration 0030) on every insert and on every update that sets
		 * `content` or this column, whatever value the write gives it. Null for a note stored before
		 * the column, until the background job fills it (`fillTextWords`); a search parses the text
		 * of such a note. No index: the search in a mount also matches the path, so it reads every
		 * note of the mount.
		 */
		textWords: tsvector('text_words'),
		/** Bytes of `content`, summed per owner for the storage cap. */
		sizeBytes: integer('size_bytes').generatedAlwaysAs(sql`octet_length(content)`),
		deletedAt: timestamp('deleted_at', { withTimezone: true }),
		...timestamps
	},
	(t) => [
		uniqueIndex('note_owner_path_live_idx')
			.on(t.ownerId, t.path)
			.where(sql`${t.deletedAt} is null`),
		// Every note of an owner, the recycle bin included: the storage total is an index-only sum.
		index('note_owner_size_idx').on(t.ownerId, t.sizeBytes),
		index('note_search_idx').using('gin', t.search),
		index('note_tags_idx').using('gin', t.tags),
		index('note_links_idx').using('gin', t.links),
		// The few notes the background job has to parse again.
		index('note_meta_pending_idx')
			.on(t.metaRetryAt)
			.where(sql`${t.metaPending}`)
	]
);

export const changeKind = pgEnum('change_kind', ['create', 'update', 'move', 'delete', 'restore']);

/** One row per write. `content` is the state after the change. */
export const noteVersion = pgTable(
	'note_version',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		noteId: uuid('note_id')
			.notNull()
			.references(() => note.id, { onDelete: 'cascade' }),
		version: integer('version').notNull(),
		kind: changeKind('kind').notNull(),
		path: text('path').notNull(),
		content: text('content').notNull(),
		actorUserId: text('actor_user_id').references(() => user.id, { onDelete: 'set null' }),
		/** Null when the change came from the site. */
		connectionId: uuid('connection_id').references(() => connection.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('note_version_note_version_idx').on(t.noteId, t.version),
		// The versions that put a note at a path, for the look-up of links to notes that moved.
		index('note_version_place_idx')
			.on(t.noteId, sql`lower(${t.path})`)
			.where(sql`${t.kind} in ('create', 'move', 'restore')`)
	]
);

/**
 * A note a person marked as a favourite: their own, or one of a shared folder or team space.
 * It follows the note (same id) through renames, moves and the recycle bin, and goes with the
 * note or the person. Read only through `favourites.ts`, which shows notes the person can read.
 */
export const favourite = pgTable(
	'favourite',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		noteId: uuid('note_id')
			.notNull()
			.references(() => note.id, { onDelete: 'cascade' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.userId, t.noteId] }), index('favourite_note_idx').on(t.noteId)]
);

export const connectionKind = pgEnum('connection_kind', ['oauth', 'api_token']);
export const connectionAccess = pgEnum('connection_access', ['read', 'write']);
export const connectionStatus = pgEnum('connection_status', ['pending', 'active', 'revoked']);

/**
 * One authorization of one agent: an OAuth consent (referenced by its
 * consent reference id) or an API token. Holds the scope every tool enforces.
 */
export const connection = pgTable(
	'connection',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		kind: connectionKind('kind').notNull(),
		access: connectionAccess('access').notNull(),
		allFolders: boolean('all_folders').notNull(),
		status: connectionStatus('status').notNull().default('pending'),
		/** OAuth client id, for display and audit. */
		clientId: text('client_id'),
		/** Browser session that is completing the OAuth consent. */
		pendingSessionId: text('pending_session_id'),
		/** SHA-256 of the API token. The token itself is shown once. */
		tokenHash: text('token_hash').unique(),
		tokenHint: text('token_hint'),
		lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
		revokedAt: timestamp('revoked_at', { withTimezone: true }),
		...timestamps
	},
	(t) => [
		index('connection_user_idx').on(t.userId),
		index('connection_pending_idx').on(t.pendingSessionId)
	]
);

/** Folders a connection may see when `allFolders` is false. Sub-folders included. */
export const connectionFolder = pgTable(
	'connection_folder',
	{
		connectionId: uuid('connection_id')
			.notNull()
			.references(() => connection.id, { onDelete: 'cascade' }),
		folderId: uuid('folder_id')
			.notNull()
			.references(() => folder.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ columns: [t.connectionId, t.folderId] })]
);

/**
 * A change the person made to a connection's access or folders, for their activity view.
 * Folders by id only: their names are resolved for the person when shown.
 */
export const connectionChange = pgTable(
	'connection_change',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		connectionId: uuid('connection_id')
			.notNull()
			.references(() => connection.id, { onDelete: 'cascade' }),
		/** The new access level, null when it did not change. */
		access: connectionAccess('access'),
		/** The new folder choice (true for all folders), null when it did not change. */
		allFolders: boolean('all_folders'),
		foldersAdded: uuid('folders_added')
			.array()
			.notNull()
			.default(sql`'{}'::uuid[]`),
		foldersRemoved: uuid('folders_removed')
			.array()
			.notNull()
			.default(sql`'{}'::uuid[]`),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('connection_change_connection_idx').on(t.connectionId, t.createdAt)]
);

export const folderChangeKind = pgEnum('folder_change_kind', [
	'created',
	'renamed',
	'moved',
	'deleted'
]);

/**
 * One row per folder operation asked for in a notebook, kept as long as the activity view
 * shows it. A team space has its audit log (`team_event`) and no row here.
 */
export const folderChange = pgTable(
	'folder_change',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** The owner of the notebook, also when someone they share the folder with acts. */
		ownerId: text('owner_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
		/** Null when the change came from the site. */
		connectionId: uuid('connection_id').references(() => connection.id, { onDelete: 'set null' }),
		kind: folderChangeKind('kind').notNull(),
		/** The folder's path after the change, as its owner sees it. */
		path: text('path').notNull(),
		/** The path before a rename or a move. */
		previousPath: text('previous_path'),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('folder_change_owner_idx').on(t.ownerId, t.createdAt),
		index('folder_change_connection_idx').on(t.connectionId, t.createdAt)
	]
);

export const shareAccess = pgEnum('share_access', ['read', 'write']);

/** A share waits for the recipient's answer (decision 0049); only an accepted one is mounted. */
export const shareStatus = pgEnum('share_status', ['pending', 'accepted', 'declined']);

/**
 * A folder shared by its owner with another person (option A: the folder keeps its
 * owner). Once the recipient accepts it, they see it at the place `lib/notes/mount-path.ts`
 * gives it. Until the invited email has an account, `granteeId` is null.
 */
export const share = pgTable(
	'share',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		folderId: uuid('folder_id')
			.notNull()
			.references(() => folder.id, { onDelete: 'cascade' }),
		ownerId: text('owner_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		granteeEmail: text('grantee_email').notNull(),
		granteeId: text('grantee_id').references(() => user.id, { onDelete: 'cascade' }),
		access: shareAccess('access').notNull(),
		status: shareStatus('status').notNull().default('pending'),
		/** When the recipient accepted or declined. */
		respondedAt: timestamp('responded_at', { withTimezone: true }),
		/** Set when the share is accepted; null while it is pending or declined. */
		mountName: text('mount_name'),
		/**
		 * The recipient's own folder that holds the share in their notebook (decision 0164). Null is
		 * the default place, where the share goes back when that folder is deleted.
		 */
		parentFolderId: uuid('parent_folder_id').references(() => folder.id, { onDelete: 'set null' }),
		/** Fingerprint of the folder's skills the recipient accepted; other skills stay inactive. */
		skillsAcceptedHash: text('skills_accepted_hash'),
		/**
		 * The mount name in that fingerprint: the one the share had before its first new name, so
		 * that a rename by the owner keeps the acceptance. Null while the share never had another.
		 */
		skillsMountName: text('skills_mount_name'),
		/** The owner gave the folder a new name that `mountName` does not follow yet. */
		renamePending: boolean('rename_pending').notNull().default(false),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('share_folder_email_idx').on(t.folderId, t.granteeEmail),
		uniqueIndex('share_grantee_mount_idx')
			.on(t.granteeId, sql`lower(${t.mountName})`)
			.where(sql`${t.granteeId} is not null`),
		index('share_grantee_idx').on(t.granteeId),
		// The delete of a folder looks up the shares it holds.
		index('share_parent_folder_idx').on(t.parentFolderId),
		index('share_email_idx').on(t.granteeEmail)
	]
);

/** The mount names a share had before its owner renamed the folder: paths with them still open it. */
export const shareFormerName = pgTable(
	'share_former_name',
	{
		shareId: uuid('share_id')
			.notNull()
			.references(() => share.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		/** When the share last stopped having the name. Of two shares that had it, the later one keeps it. */
		replacedAt: timestamp('replaced_at', { withTimezone: true }).notNull()
	},
	(t) => [primaryKey({ columns: [t.shareId, t.name] })]
);

/**
 * The last time a person declined a folder. It outlives the share, so sharing the same
 * folder with them again within the quiet period sends no email (decision 0049).
 */
export const shareDecline = pgTable(
	'share_decline',
	{
		folderId: uuid('folder_id')
			.notNull()
			.references(() => folder.id, { onDelete: 'cascade' }),
		granteeEmail: text('grantee_email').notNull(),
		declinedAt: timestamp('declined_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [primaryKey({ columns: [t.folderId, t.granteeEmail] })]
);

/**
 * Moments in a person's start, for onboarding and lifecycle emails. Activation: the
 * assistant's first note opened in the browser. Habit: the assistant reads the notebook
 * on a later day.
 */
export const userMilestone = pgTable('user_milestone', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	firstSignInAt: timestamp('first_sign_in_at', { withTimezone: true }),
	firstCallAt: timestamp('first_call_at', { withTimezone: true }),
	firstAgentNoteAt: timestamp('first_agent_note_at', { withTimezone: true }),
	firstAgentNotePath: text('first_agent_note_path'),
	activatedAt: timestamp('activated_at', { withTimezone: true }),
	habitAt: timestamp('habit_at', { withTimezone: true }),
	templateUsed: text('template_used'),
	/** The Demo folder was made, once per account. */
	demoCreatedAt: timestamp('demo_created_at', { withTimezone: true }),
	/**
	 * The welcome email (A1) is due from this moment, set at sign-up. The email tick sends it;
	 * accounts from before the tick sent it have none and never get it from there.
	 */
	welcomeDueAt: timestamp('welcome_due_at', { withTimezone: true })
});

/** How a person sees their notebook on every device. No row: the defaults. */
export const notebookPreference = pgTable('notebook_preference', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	/** The order of the sidebar's tree, one of `NOTE_ORDERS`; any other value reads as by name. */
	noteOrder: text('note_order').notNull(),
	/** Where its folders go, one of `FOLDER_POSITIONS`; any other value reads as first. */
	folderPosition: text('folder_position').notNull().default('first'),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/**
 * Email preferences: language, the separate marketing consent, the opt-in list of releases
 * and security notices, and the unsubscribe token.
 */
export const emailPreference = pgTable('email_preference', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	locale: text('locale').notNull().default('pt-pt'),
	marketing: boolean('marketing').notNull().default(false),
	releases: boolean('releases').notNull().default(false),
	unsubscribeToken: text('unsubscribe_token').notNull().unique(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/** Every lifecycle email sent. `key` makes each one go at most once (e.g. "A2", or "B1:2026-11-23"). */
export const emailLog = pgTable(
	'email_log',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		emailId: text('email_id').notNull(),
		key: text('key').notNull(),
		sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [uniqueIndex('email_log_user_key_idx').on(t.userId, t.key)]
);

/** The plan of a person on the hosted service. No row: the default plan. */
export const userPlan = pgTable('user_plan', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	plan: text('plan').notNull(),
	/** Accepted invitations so far; each adds notes up to the plan's ceiling. */
	acceptedInvites: integer('accepted_invites').notNull().default(0),
	/** Creations refused by the note limit since it was reached (for the C4 email). */
	refusedCreates: integer('refused_creates').notNull().default(0),
	/** Code for links that invite friends (/convite/<code>). */
	inviteCode: text('invite_code').unique(),
	/** A plan an admin set by hand ends here: from then on the person is on the default plan. */
	planEndsAt: timestamp('plan_ends_at', { withTimezone: true }),
	/** The admin who set the plan by hand; null for a plan that came any other way. */
	planSetBy: text('plan_set_by').references(() => user.id, { onDelete: 'set null' }),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/** Who brought whom: one row per new account, so an invitation only counts once. */
export const inviteRedemption = pgTable('invite_redemption', {
	newUserId: text('new_user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	inviterId: text('inviter_id')
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const billingInterval = pgEnum('billing_interval', ['month', 'year']);
export const subscriptionStatus = pgEnum('subscription_status', [
	'active',
	'past_due',
	'paused',
	'ended'
]);

/**
 * The billing of a paid plan, a person's or a paid team's: its period, a failed payment, a
 * cancellation, a pause and its end. Flow D reads it. Simulated without Stripe; with Stripe,
 * its webhooks write the same states (decision 0129).
 */
export const subscription = pgTable('subscription', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	plan: text('plan').notNull(),
	interval: billingInterval('interval').notNull(),
	status: subscriptionStatus('status').notNull(),
	/** End of the paid period: the next renewal, the end of a cancelled plan or of a pause. */
	periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
	/** Cancelled: the plan ends at `periodEnd` instead of renewing. */
	cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
	cancelReason: text('cancel_reason'),
	cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
	/** A pause of this many months starts at `periodEnd`. */
	pauseMonths: integer('pause_months'),
	pausedUntil: timestamp('paused_until', { withTimezone: true }),
	/** The renewal charge failed at this moment. */
	paymentFailedAt: timestamp('payment_failed_at', { withTimezone: true }),
	endedAt: timestamp('ended_at', { withTimezone: true }),
	/** `cancelled` or `payment_failed`. */
	endReason: text('end_reason'),
	/** The Stripe subscription that runs this billing; null for simulated billing. */
	stripeSubscriptionId: text('stripe_subscription_id').unique(),
	/** Stripe's page where the open invoice of a failed payment is paid or confirmed. */
	paymentUrl: text('payment_url'),
	/** The failed payment waits for the person to confirm it with their bank (SCA). */
	paymentActionRequired: boolean('payment_action_required').notNull().default(false),
	...timestamps
});

/** Stripe events already handled, so a retried or repeated delivery changes nothing. */
export const stripeEvent = pgTable('stripe_event', {
	id: text('id').primaryKey(),
	type: text('type').notNull(),
	processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow()
});

export interface EmailIssueText {
	subject: string;
	/** Markdown. */
	body: string;
	button: { label: string; url: string } | null;
}

/** An issue of an opt-in list (flow H), written by people and queued by `scripts/send-issue.ts`. */
export const emailIssue = pgTable('email_issue', {
	id: uuid('id').primaryKey().defaultRandom(),
	/** `news` (the marketing consent) or `releases` (the list of releases and security notices). */
	list: text('list').notNull(),
	content: jsonb('content').$type<Record<'en' | 'pt-pt', EmailIssueText>>().notNull(),
	createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
	/** Every opted-in person has it. */
	completedAt: timestamp('completed_at', { withTimezone: true }),
	sent: integer('sent').notNull().default(0)
});

/** Data collected at checkout. */
export const billingProfile = pgTable('billing_profile', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	country: text('country').notNull(),
	vatNumber: text('vat_number'),
	/** The Stripe customer of this account (a person, or the account that owns a team space). */
	stripeCustomerId: text('stripe_customer_id').unique(),
	updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

/** Tool calls per connection and day: the activity view and the habit signals read it. */
export const connectionUsage = pgTable(
	'connection_usage',
	{
		connectionId: uuid('connection_id')
			.notNull()
			.references(() => connection.id, { onDelete: 'cascade' }),
		day: date('day').notNull(),
		reads: integer('reads').notNull().default(0),
		writes: integer('writes').notNull().default(0)
	},
	(t) => [primaryKey({ columns: [t.connectionId, t.day] })]
);

/**
 * The install itself, one row (id 1): the first-run setup of a self-hosted instance and its
 * admin. The settings live in the environment and the settings file, not here.
 */
export const instance = pgTable(
	'instance',
	{
		id: integer('id').primaryKey().default(1),
		/** Printed to the server log while setup is pending. Whoever has it may run the setup. */
		setupCode: text('setup_code'),
		/** The setup wizard saved the settings: its account step is next. */
		settingsSavedAt: timestamp('settings_saved_at', { withTimezone: true }),
		/** The address the setup wizard is signing in as the admin. */
		adminEmail: text('admin_email'),
		/** The account the setup wizard made the first admin. Admins live in `admin`. */
		adminUserId: text('admin_user_id').references(() => user.id, { onDelete: 'set null' }),
		setupCompletedAt: timestamp('setup_completed_at', { withTimezone: true }),
		/**
		 * Who may sign up, as an admin saved it in the Admin tab. Null until then: SIGNUPS and
		 * SIGNUP_ALLOW give the value.
		 */
		signups: text('signups'),
		signupAllow: text('signup_allow'),
		...timestamps
	},
	(t) => [
		check('instance_single_row', sql`${t.id} = 1`),
		check('instance_signups', sql`${t.signups} in ('open', 'invite-only')`)
	]
);

/**
 * The admins of the installation, who see the Admin tab. `source` says how each became one:
 * `configuration` (ADMIN_EMAIL), `setup` (the setup wizard) or `admin` (added in the tab).
 */
export const admin = pgTable('admin', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	source: text('source').notNull(),
	addedBy: text('added_by').references(() => user.id, { onDelete: 'set null' }),
	addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow()
});

/**
 * One row per admin action, written in the action's transaction. `targetUserId` holds no
 * reference, so a row outlives the account it was about. `details` never hold note text,
 * titles, folder names or other people's content.
 */
export const adminAction = pgTable(
	'admin_action',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
		/** Null when the configuration did it (ADMIN_EMAIL). */
		actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
		action: text('action').notNull(),
		targetUserId: text('target_user_id'),
		details: jsonb('details')
			.$type<Record<string, string | number | boolean | null>>()
			.notNull()
			.default({})
	},
	(t) => [index('admin_action_at_idx').on(t.at)]
);

/**
 * A suspended account: the person still signs in, but sees only a notice and the export, and
 * every write is refused. Nothing is deleted; removing the row restores everything.
 */
export const userSuspension = pgTable('user_suspension', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	suspendedBy: text('suspended_by').references(() => user.id, { onDelete: 'set null' }),
	suspendedAt: timestamp('suspended_at', { withTimezone: true }).notNull().defaultNow()
});

/**
 * An email the SMTP server did not take: what kind it was, when, and the SMTP reply code or
 * the error's class. Never the recipient, the subject or the body. The tick deletes old rows.
 */
export const emailFailure = pgTable(
	'email_failure',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
		kind: text('kind').notNull(),
		smtpCode: integer('smtp_code'),
		errorClass: text('error_class')
	},
	(t) => [index('email_failure_at_idx').on(t.at)]
);

/**
 * A one-way hash of a deleted account's id (`deletedAccountHash` in scripts/account-deletion.ts),
 * kept only to delete the account again after a backup restore. The tick deletes rows older
 * than 30 days.
 */
export const deletedAccount = pgTable(
	'deleted_account',
	{
		idHash: text('id_hash').primaryKey(),
		deletedAt: timestamp('deleted_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('deleted_account_deleted_at_idx').on(t.deletedAt)]
);

/**
 * Runs of operations: the nightly database dump outside the app inserts a row after each
 * successful run, and a one-off task at start-up inserts one so it never runs again.
 */
export const operationRun = pgTable(
	'operation_run',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/**
		 * `db_dump`, `skill_copies_returned` (`returnUnchangedCopiesOnce`), or
		 * `note_plain_text_filled` or `note_page_meta_v<N>_filled` for the page metadata of version N
		 * (`fillStoredValues`), or `note_text_words_filled` (`fillTextWords`).
		 */
		kind: text('kind').notNull(),
		finishedAt: timestamp('finished_at', { withTimezone: true }).notNull().defaultNow(),
		bytes: bigint('bytes', { mode: 'number' })
	},
	(t) => [index('operation_run_kind_idx').on(t.kind, t.finishedAt)]
);

/** `lapsed`: a paid team whose payment failed for 14 days, read-only like an ended trial. */
export const teamStatus = pgEnum('team_status', ['trial', 'active', 'lapsed']);
export const teamRole = pgEnum('team_role', ['admin', 'member']);

/**
 * A team on the team plan. Its space is a folder of `ownerUserId`, an account nobody signs
 * in as, so the notes belong to the team and stay when people leave (decision 0027). Every
 * member sees the folder as a mount.
 */
export const team = pgTable('team', {
	id: uuid('id').primaryKey().defaultRandom(),
	name: text('name').notNull(),
	ownerUserId: text('owner_user_id')
		.notNull()
		.unique()
		.references(() => user.id, { onDelete: 'cascade' }),
	folderId: uuid('folder_id')
		.notNull()
		.references(() => folder.id, { onDelete: 'cascade' }),
	/**
	 * `trial` until the simulated checkout; a trial past `trialEndsAt` is read-only, and so is
	 * a `lapsed` team until a payment goes through. A paid team's billing is the
	 * `subscription` row of `ownerUserId`.
	 */
	status: teamStatus('status').notNull(),
	seats: integer('seats').notNull(),
	createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
	trialStartedAt: timestamp('trial_started_at', { withTimezone: true }),
	trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
	/** Set once when a trial ends without payment (by the scheduler or the first read after it). */
	trialEndedAt: timestamp('trial_ended_at', { withTimezone: true }),
	paidAt: timestamp('paid_at', { withTimezone: true }),
	...timestamps
});

/** A person in a team. One team per account. */
export const teamMember = pgTable(
	'team_member',
	{
		teamId: uuid('team_id')
			.notNull()
			.references(() => team.id, { onDelete: 'cascade' }),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		role: teamRole('role').notNull(),
		/** How the team space appears in this person's notebook: `@<mountName>/…`. */
		mountName: text('mount_name').notNull(),
		/** Connections created up to this moment no longer see the team space. */
		connectionsRevokedAt: timestamp('connections_revoked_at', { withTimezone: true }),
		joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.teamId, t.userId] }),
		uniqueIndex('team_member_user_idx').on(t.userId)
	]
);

/** An invitation to a team, by email. It waits for the account and for the person to accept. */
export const teamInvitation = pgTable(
	'team_invitation',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		teamId: uuid('team_id')
			.notNull()
			.references(() => team.id, { onDelete: 'cascade' }),
		email: text('email').notNull(),
		invitedBy: text('invited_by').references(() => user.id, { onDelete: 'set null' }),
		createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('team_invitation_team_email_idx').on(t.teamId, t.email),
		index('team_invitation_email_idx').on(t.email)
	]
);

/** Who used their one team trial. */
export const teamTrial = pgTable('team_trial', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	teamId: uuid('team_id').references(() => team.id, { onDelete: 'set null' }),
	startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow()
});

/**
 * The team's audit log: what happened, who did it and when. Names are copied in, so the
 * log still reads after a person leaves or deletes their account.
 */
export const teamEvent = pgTable(
	'team_event',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		teamId: uuid('team_id')
			.notNull()
			.references(() => team.id, { onDelete: 'cascade' }),
		at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
		kind: text('kind').notNull(),
		actorId: text('actor_id').references(() => user.id, { onDelete: 'set null' }),
		/** "Name <email>" of the actor at the time; null for the system. */
		actorLabel: text('actor_label'),
		/** The connection an assistant used; null on the site. */
		via: text('via'),
		/** What it was about: an email, or a path inside the team space. */
		subject: text('subject'),
		details: jsonb('details').$type<Record<string, string | number | null>>().notNull().default({})
	},
	(t) => [index('team_event_team_at_idx').on(t.teamId, t.at)]
);

/**
 * Request counters of the rate limiter, shared by every instance of the app: one row per
 * key ("<limit>:<who>"), counting requests until `reset_at`. Expired rows are deleted.
 */
export const rateLimit = pgTable(
	'rate_limit',
	{
		key: text('key').primaryKey(),
		count: integer('count').notNull(),
		resetAt: timestamp('reset_at', { withTimezone: true }).notNull()
	},
	(t) => [index('rate_limit_reset_idx').on(t.resetAt)]
);

/**
 * Note texts whose render or parse ran out of time a moment ago, so that the same person's
 * next page shows them as plain text at once, without a worker (decision 0145). `key` is the
 * SHA-256 of the person's id and the text: a row names neither, and only a request of the same
 * person for the same text can find it. Rows live a few minutes, by the database's clock; the
 * periodic tick deletes them after that.
 */
export const renderTimeout = pgTable(
	'render_timeout',
	{
		key: text('key').primaryKey(),
		expiresAt: timestamp('expires_at', { withTimezone: true }).notNull()
	},
	(t) => [index('render_timeout_expires_idx').on(t.expiresAt)]
);

/**
 * The app processes that run on this database, one row each, kept fresh by the process's
 * heartbeat (`src/lib/server/instance/processes.ts`). A row not seen for a minute, by the
 * database's clock, belongs to a process that ended. The fingerprint tells two auth secrets
 * apart and says nothing of them. The host name (the pod name, the container id) lets a
 * restarted process find the row of its own previous run.
 */
export const appProcess = pgTable('app_process', {
	id: uuid('id').primaryKey(),
	secretFingerprint: text('secret_fingerprint').notNull(),
	hostName: text('host_name').notNull(),
	seenAt: timestamp('seen_at', { withTimezone: true }).notNull()
});

export * from './auth.schema';
