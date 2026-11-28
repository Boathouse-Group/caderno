import { error, fail, type ActionFailure } from '@sveltejs/kit';
import { count, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { getLocale } from '#lib/paraglide/runtime.js';
import { db } from '#lib/server/db/index.ts';
import { passkey } from '#lib/server/db/schema.ts';
import { logger } from '#lib/server/logger.ts';
import {
	AdminError,
	addAdmin,
	isAdmin,
	listAdmins,
	removeAdmin
} from '#lib/server/admin/admins.ts';
import {
	AccountActionRefused,
	accountCard,
	deleteAccountByAdmin,
	endSessions,
	reactivateAccount,
	revokeConnections,
	SEARCH_LIMIT,
	searchAccounts,
	suspendAccount
} from '#lib/server/admin/accounts.ts';
import { adminLog, recordAdminAction } from '#lib/server/admin/log.ts';
import { ACTIVE_DAYS, instanceStatus } from '#lib/server/admin/status.ts';
import { EMAIL_FAILURE_RETENTION_DAYS } from '#lib/server/emails/failures.ts';
import { FRESH_SIGN_IN_MINUTES, isFreshSignIn } from '#lib/server/instance/fresh-sign-in.ts';
import { confirmRecentSignInCode, sendRecentSignInCode } from '#lib/server/admin/recent-sign-in.ts';
import {
	saveSettingsAction,
	settingsFormData,
	testEmailAction
} from '#lib/server/instance/settings-form.ts';
import { saveSignupSettings, signupSettings } from '#lib/server/instance/signups.ts';
import { plansConfig } from '#lib/server/plans/config.ts';
import { noLimitsForEveryone, plansEnabled, setPlanByAdmin } from '#lib/server/plans/plans.ts';
import { pricesIn, pricingConfig } from '#lib/server/site/pricing.ts';
import {
	accountDeletionSchema,
	recentSignInCodeSchema,
	accountTargetSchema,
	addAdminSchema,
	planChangeSchema,
	planEnd,
	removeAdminSchema,
	signupsSchema
} from '#lib/schemas/admin.ts';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

const PAGE = '/settings/admin';

/** What the recent sign-in's two steps answer. */
export type RecentAnswer =
	| 'sent'
	| 'confirmed'
	| 'limited'
	| 'error'
	| 'failed'
	| 'malformed'
	| 'invalid'
	| 'attempts'
	| 'closed';

/** The part of the page an action belongs to: its outcome shows there. */
export type AdminSection = 'accounts' | 'signups' | 'admins';

/** What an action reports back to the page. */
export type AdminDone =
	| { kind: 'plan' | 'suspended' | 'reactivated' | 'signups' }
	| { kind: 'sessions' | 'connections'; count: number }
	| { kind: 'deleted' | 'admin-added' | 'admin-removed'; email: string };

export interface AdminOutcome {
	section: AdminSection;
	done?: AdminDone;
	/** Why nothing changed: an error code (texts.ts), or the sign-in is not recent. */
	error?: string;
	/** Every case a deletion refused. */
	codes?: string[];
	reauth?: boolean;
}

/** Viewing the tab needs the admin role only; everyone else gets 404, as for a missing page. */
async function requireAdmin({ locals }: Pick<RequestEvent, 'locals'>): Promise<string> {
	if (!locals.user || !(await isAdmin(locals.user.id))) error(404, 'not_found');
	return locals.user.id;
}

class Refusal extends Error {
	constructor(
		readonly status: number,
		readonly code: string
	) {
		super(`admin action refused: ${code}`);
	}
}

/** A refusal the action throws to end with an error code and nothing changed. */
function refuse(code: string, status = 400): never {
	throw new Refusal(status, code);
}

async function posted<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
	const result = schema.safeParse(Object.fromEntries(await request.formData()));
	if (!result.success) refuse('invalid');
	return result.data;
}

/**
 * Runs one action of the tab: admins only, and every action needs a sign-in from the last
 * few minutes, so a session left open or stolen cannot change accounts, admins or sign-ups.
 * Refusals come back to the action's section with nothing changed.
 */
function adminAction(
	section: AdminSection,
	run: (event: RequestEvent, actorId: string) => Promise<AdminDone>
) {
	return async (event: RequestEvent): Promise<AdminOutcome | ActionFailure<AdminOutcome>> => {
		const actorId = await requireAdmin(event);
		if (!isFreshSignIn(event.locals.session)) return fail(403, { section, reauth: true });
		try {
			return { section, done: await run(event, actorId) };
		} catch (err) {
			if (err instanceof Refusal) {
				return fail(err.status, { section, error: err.code });
			}
			if (err instanceof AdminError) return fail(409, { section, error: err.code });
			if (err instanceof AccountActionRefused) {
				return fail(409, { section, error: err.code, codes: [...err.codes] });
			}
			throw err;
		}
	};
}

export const load: PageServerLoad = async (event) => {
	const me = await requireAdmin(event);
	const url = event.url;
	const q = url.searchParams.get('q')?.trim() ?? '';
	const selected = url.searchParams.get('account');
	// The log's page: older or newer than a row, by its id; the newest rows without either.
	const older = url.searchParams.get('older');
	const newer = url.searchParams.get('newer');
	const logCursor = older ? { older } : newer ? { newer } : null;
	const hosted = plansEnabled();
	const config = plansConfig();
	const prices = pricesIn(pricingConfig(), getLocale());

	const noLimits = noLimitsForEveryone();
	const [results, card, admins, signups, status, log, passkeys] = await Promise.all([
		searchAccounts(q),
		selected ? accountCard(selected) : null,
		listAdmins(),
		signupSettings(),
		instanceStatus(),
		adminLog(logCursor),
		db
			.select({ n: count() })
			.from(passkey)
			.where(eq(passkey.userId, me))
			.then(([r]) => r.n)
	]);

	const session = event.locals.session;
	return {
		/** Until when the sign-in is recent (ms since the epoch), 0 when it is not. */
		freshUntil:
			session && isFreshSignIn(session)
				? new Date(session.createdAt).getTime() + FRESH_SIGN_IN_MINUTES * 60_000
				: 0,
		freshMinutes: FRESH_SIGN_IN_MINUTES,
		email: event.locals.user!.email,
		hasPasskey: passkeys > 0,
		hosted,
		search: { q, results, more: results.length >= SEARCH_LIMIT, limit: SEARCH_LIMIT },
		account: card,
		planIds: config ? Object.keys(config.plans) : [],
		admins: admins.map((a) => ({ ...a, you: a.userId === me })),
		signups: { open: signups.mode === 'open', allow: signups.allowText, saved: signups.saved },
		limits: {
			/** NO_LIMITS: shown, never changed here. */
			noLimits,
			defaultPlan: config?.defaultPlan ?? null,
			plans: config
				? Object.entries(config.plans).map(([id, p]) => ({
						id,
						notes: p.notes,
						assistants: p.assistants,
						historyDays: p.historyDays,
						sharedFolders: p.sharedFolders,
						storageBytes: p.storageBytes ?? null,
						price: prices[id] ? { month: prices[id].month, year: prices[id].year } : null
					}))
				: []
		},
		status: { ...status, activeDays: ACTIVE_DAYS, failureDays: EMAIL_FAILURE_RETENTION_DAYS },
		log,
		// The email server and the sign-in provider of a self-hosted install, as the Instance tab had them.
		settings: hosted ? null : await settingsFormData()
	};
};

export const actions: Actions = {
	/** The recent sign-in, step one: a code by email to the signed-in admin. */
	sendCode: async (event) => {
		await requireAdmin(event);
		const sent = await sendRecentSignInCode(
			event.locals.user!,
			event.locals.clientIp,
			getLocale() === 'en' ? 'en' : 'pt-pt'
		);
		if (sent === 'sent') return { recent: 'sent' as const };
		return fail(sent === 'limited' ? 429 : 500, { recent: sent });
	},

	/** Step two: the typed code signs in again, and the page's next request is recent. */
	confirmCode: async (event) => {
		await requireAdmin(event);
		const input = recentSignInCodeSchema.safeParse(
			Object.fromEntries(await event.request.formData())
		);
		if (!input.success) return fail(400, { recent: 'malformed' as const });
		const checked = await confirmRecentSignInCode(
			event.locals.user!,
			input.data.code,
			event.locals.clientIp,
			event.request.headers
		);
		if (checked === 'confirmed') return { recent: 'confirmed' as const };
		const status = checked === 'limited' ? 429 : checked === 'failed' ? 500 : 400;
		return fail(status, { recent: checked });
	},

	setPlan: adminAction('accounts', async ({ request }, actorId) => {
		const input = await posted(request, planChangeSchema).catch(() => refuse('plan'));
		if (!plansConfig()?.plans[input.plan]) refuse('plan');
		const endsAt = planEnd(input.endsOn);
		if (endsAt && endsAt <= new Date()) refuse('plan');
		if (!(await accountCard(input.userId))) refuse('not_found', 404);
		await setPlanByAdmin(actorId, input.userId, input.plan, endsAt);
		return { kind: 'plan' };
	}),

	suspend: adminAction('accounts', async ({ request }, actorId) => {
		await suspendAccount(actorId, (await posted(request, accountTargetSchema)).userId);
		return { kind: 'suspended' };
	}),

	reactivate: adminAction('accounts', async ({ request }, actorId) => {
		await reactivateAccount(actorId, (await posted(request, accountTargetSchema)).userId);
		return { kind: 'reactivated' };
	}),

	endSessions: adminAction('accounts', async ({ request }, actorId) => {
		const { userId } = await posted(request, accountTargetSchema);
		return { kind: 'sessions', count: await endSessions(actorId, userId) };
	}),

	revokeConnections: adminAction('accounts', async ({ request }, actorId) => {
		const { userId } = await posted(request, accountTargetSchema);
		return { kind: 'connections', count: await revokeConnections(actorId, userId) };
	}),

	deleteAccount: adminAction('accounts', async ({ request }, actorId) => {
		const input = await posted(request, accountDeletionSchema).catch(() =>
			refuse('email_mismatch')
		);
		await deleteAccountByAdmin(actorId, input.userId, input.email);
		logger.warn({ admin: actorId, userId: input.userId }, 'account deleted in the Admin tab');
		return { kind: 'deleted', email: input.email };
	}),

	signups: adminAction('signups', async ({ request }, actorId) => {
		const input = await posted(request, signupsSchema).catch(() => refuse('allow'));
		await saveSignupSettings(actorId, {
			mode: input.open ? 'open' : 'invite-only',
			allowText: input.allow
		});
		return { kind: 'signups' };
	}),

	addAdmin: adminAction('admins', async ({ request }, actorId) => {
		const input = await posted(request, addAdminSchema).catch(() => refuse('no_account'));
		await addAdmin(actorId, input.email);
		return { kind: 'admin-added', email: input.email };
	}),

	removeAdmin: adminAction('admins', async ({ request }, actorId) => {
		const { userId } = await posted(request, removeAdminSchema).catch(() => refuse('not_admin'));
		const email = (await listAdmins()).find((a) => a.userId === userId)?.email ?? '';
		await removeAdmin(actorId, userId);
		return { kind: 'admin-removed', email };
	}),

	// The email server and the sign-in provider of a self-hosted install, with the settings
	// form's own answers (and its own recent sign-in check).
	settings: async (event) => {
		const actorId = await requireAdmin(event);
		if (plansEnabled()) error(404, 'not_found');
		const outcome = await saveSettingsAction(
			event.request,
			(origin) => `${origin}${PAGE}`,
			isFreshSignIn(event.locals.session)
		);
		if (outcome.saved) {
			// The settings live in a file, not the database: the log row follows the save.
			await recordAdminAction(db, { actorId, action: 'instance_settings_saved' });
			logger.warn({ admin: actorId }, 'instance settings saved');
		}
		return outcome.response;
	},
	testEmail: async (event) => {
		await requireAdmin(event);
		if (plansEnabled()) error(404, 'not_found');
		return testEmailAction(event.request, isFreshSignIn(event.locals.session));
	}
};
