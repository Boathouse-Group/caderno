import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { devToolsEnabled } from '#lib/server/dev-tools.ts';
import { runEmailTickLocked } from '#lib/server/emails/engine.ts';
import type { RequestHandler } from './$types';

const body = z.object({ at: z.iso.datetime({ offset: true }).optional() });

/** How long a request waits for a tick that is already running. */
const WAIT_MS = 15_000;

/**
 * Development only: runs the timed emails now, or as if it were `at` (JSON body), so the
 * end-to-end tests can see a weekly summary or a trial email without waiting. With `at` it
 * only acts on the signed-in person's own account and the teams they administer, so nobody
 * can move other accounts through time. It waits a while for a tick that is already running
 * and answers 503 when that does not end. Answers 404 unless DEV_TOOLS is on.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
	if (!devToolsEnabled) error(404, 'not_found');
	if (!locals.user) error(401, 'not_signed_in');
	const parsed = body.safeParse(await request.json().catch(() => ({})));
	if (!parsed.success) error(400, 'bad_request');
	const { at } = parsed.data;
	const sent = await runEmailTickLocked(at ? new Date(at) : new Date(), {
		waitMs: WAIT_MS,
		userId: at ? locals.user.id : undefined
	});
	if (sent === null) error(503, 'tick_busy');
	return json({ sent });
};
