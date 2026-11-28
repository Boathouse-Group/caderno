import { eq } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import { db } from '#lib/server/db/index.ts';
import { emailPreference } from '#lib/server/db/schema.ts';
import { unsubscribeByToken, type EmailList } from '#lib/server/emails/engine.ts';
import type { Actions, PageServerLoad } from './$types';

/** `?list=releases` leaves the list of releases and security notices; otherwise marketing. */
function listOf(url: URL): EmailList {
	return url.searchParams.get('list') === 'releases' ? 'releases' : 'marketing';
}

/** Stop marketing emails, or the releases list, without signing in. Transactional emails keep going. */
export const load: PageServerLoad = async ({ params, url }) => {
	const list = listOf(url);
	const [row] = await db
		.select({ marketing: emailPreference.marketing, releases: emailPreference.releases })
		.from(emailPreference)
		.where(eq(emailPreference.unsubscribeToken, params.token));
	if (!row) error(404, 'not_found');
	return { list, subscribed: row[list] };
};

export const actions: Actions = {
	// Also the target of one-click unsubscribe (RFC 8058) from mail clients.
	default: async ({ params, url }) => {
		if (!(await unsubscribeByToken(params.token, listOf(url)))) error(404, 'not_found');
		return { done: true };
	}
};
