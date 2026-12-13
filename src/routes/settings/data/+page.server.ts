import { error, fail } from '@sveltejs/kit';
import { and, eq, inArray } from 'drizzle-orm';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { db } from '#lib/server/db/index.ts';
import { account } from '#lib/server/db/auth.schema.ts';
import { signInProvider } from '#lib/server/sign-in/provider.ts';
import {
	importMaxBytes,
	importZip,
	ImportError,
	type ImportResult
} from '#lib/server/notes/transfer.ts';
import { logger } from '#lib/server/logger.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import {
	emailPreferences,
	setMarketingConsent,
	setReleasesConsent
} from '#lib/server/emails/engine.ts';
import { MAX_NOTE_KB } from '#lib/notes/limits.ts';
import { dev } from '$app/env';
import { BODY_SIZE_LIMIT } from '$app/env/private';
import type { Actions, PageServerLoad } from './$types';

/** adapter-node allows 512K when BODY_SIZE_LIMIT is unset; `vite dev` has no limit. */
const importMax = importMaxBytes(BODY_SIZE_LIMIT ?? (dev ? Infinity : 512 * 1024));

export const load: PageServerLoad = async ({ locals, url }) => {
	if (!locals.user) error(401, 'not_signed_in');
	const [prefs, viaProvider] = await Promise.all([
		emailPreferences(locals.user.id),
		db
			.select({ id: account.id })
			.from(account)
			.where(
				and(eq(account.userId, locals.user.id), inArray(account.providerId, ['google', 'oidc']))
			)
			.limit(1)
	]);
	return {
		// A provider sign-up never asked about tips and news (decision 0049): say so here.
		providerName: viaProvider.length > 0 ? (signInProvider?.name ?? 'Google') : null,
		maxMegabytes: Math.floor((importMax / 1024 / 1024) * 10) / 10,
		maxNoteKb: MAX_NOTE_KB,
		// The export answers a refused request by coming back here.
		exportLimited: url.searchParams.get('export') === 'limited',
		marketing: prefs.marketing,
		releases: prefs.releases
	};
};

export type ImportOutcome =
	| { kind: 'done'; result: ImportResult }
	| { kind: 'error'; code: ImportError['code'] | 'missing' | 'limited' };

export const actions: Actions = {
	emails: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const data = await request.formData();
		await setMarketingConsent(locals.user.id, data.get('marketing') === 'on');
		await setReleasesConsent(locals.user.id, data.get('releases') === 'on');
		return { emailsSaved: true };
	},
	// A file upload: read from the multipart body directly (superforms adds nothing here).
	import: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const data = await request.formData();
		const file = data.get('archive');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { outcome: { kind: 'error', code: 'missing' } satisfies ImportOutcome });
		}
		if (file.size > importMax) {
			return fail(413, { outcome: { kind: 'error', code: 'too_large' } satisfies ImportOutcome });
		}
		try {
			await enforce([['import_user', locals.user.id]]);
		} catch (err) {
			if (err instanceof RateLimitError) {
				return fail(429, { outcome: { kind: 'error', code: 'limited' } satisfies ImportOutcome });
			}
			throw err;
		}
		try {
			const result = await importZip(locals.user.id, new Uint8Array(await file.arrayBuffer()), {
				overwrite: data.get('overwrite') === 'on'
			});
			logger.info({ created: result.created, updated: result.updated }, 'zip imported');
			return { outcome: { kind: 'done', result } satisfies ImportOutcome };
		} catch (err) {
			noticeWhenSuspended(err);
			if (err instanceof ImportError) {
				return fail(400, { outcome: { kind: 'error', code: err.code } satisfies ImportOutcome });
			}
			throw err;
		}
	}
};
