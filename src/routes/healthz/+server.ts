import { sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { BOOT_ID } from '#lib/server/instance/settings.ts';
import type { RequestHandler } from './$types';

/**
 * Health check for containers and Kubernetes probes: 200 while the database answers.
 * `boot` changes on every start, so a page waiting for a restart sees the new process, and
 * the settings page can prove that a new public address reaches this very process. Any page
 * may read it: it holds nothing private.
 */
const headers = { 'cache-control': 'no-store', 'access-control-allow-origin': '*' };

export const GET: RequestHandler = async () => {
	try {
		await db.execute(sql`select 1`);
	} catch {
		return Response.json({ ok: false, boot: BOOT_ID }, { status: 503, headers });
	}
	return Response.json({ ok: true, boot: BOOT_ID }, { headers });
};
